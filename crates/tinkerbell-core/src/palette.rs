//! Tag identity colors (N7). A top-level tag gets a stored color once, when it
//! is created (or on first open after the upgrade). Nothing here runs on sort,
//! rename or filter, so a color never moves by itself.

use rusqlite::params;

use crate::db::{Db, Result};

/// The approved swatches, in palette order (`styling-spec.md` §4).
pub const PALETTE: [&str; 8] = [
    "#62B8E8", // work
    "#B79CF2", // spec
    "#80C896", // home
    "#FFC94D", // ideas
    "#E986B1", // customer-meeting
    "#F2A66F", // orange
    "#65D1C1", // teal
    "#92A6FF", // periwinkle
];

/// Names that take their own spec color when they are top-level and uncolored.
const NAMED: [(&str, usize); 5] = [
    ("work", 0),
    ("spec", 1),
    ("home", 2),
    ("ideas", 3),
    ("customer-meeting", 4),
];

fn rgb(hex: &str) -> Option<[f64; 3]> {
    if hex.len() != 7 || !hex.starts_with('#') {
        return None;
    }
    let p = |i: usize| u8::from_str_radix(&hex[i..i + 2], 16).ok().map(f64::from);
    Some([p(1)?, p(3)?, p(5)?])
}

/// Weighted RGB distance ("redmean"): close enough to what the eye sees for
/// picking swatches, and cheap.
fn dist(a: [f64; 3], b: [f64; 3]) -> f64 {
    let rm = (a[0] + b[0]) / 2.0;
    let (dr, dg, db) = (a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    ((2.0 + rm / 256.0) * dr * dr + 4.0 * dg * dg + (2.0 + (255.0 - rm) / 256.0) * db * db).sqrt()
}

/// A pastel like the swatches (dark tag text stays readable), at hue `h` degrees.
fn pastel(h: f64) -> String {
    let (s, l) = (0.70, 0.70);
    let c = (1.0 - (2.0 * l - 1.0f64).abs()) * s;
    let x = c * (1.0 - ((h / 60.0) % 2.0 - 1.0).abs());
    let m = l - c / 2.0;
    let (r, g, b) = match (h / 60.0) as u32 % 6 {
        0 => (c, x, 0.0),
        1 => (x, c, 0.0),
        2 => (0.0, c, x),
        3 => (0.0, x, c),
        4 => (x, 0.0, c),
        _ => (c, 0.0, x),
    };
    let byte = |v: f64| ((v + m) * 255.0).round() as u8;
    format!("#{:02X}{:02X}{:02X}", byte(r), byte(g), byte(b))
}

/// The color whose nearest used color is farthest away (max-min distance).
/// Candidates: the 8 swatches first, then 36 pastel hues, so there is always a
/// distinct pick even when all swatches are taken. Ties go to the earlier
/// candidate. With nothing in use: the first swatch.
pub fn most_distinct(used: &[String]) -> String {
    let used: Vec<[f64; 3]> = used.iter().filter_map(|c| rgb(c)).collect();
    let candidates = PALETTE
        .iter()
        .map(|c| c.to_string())
        .chain((0..36).map(|i| pastel(f64::from(i) * 10.0)));
    let mut best = (PALETTE[0].to_string(), f64::NEG_INFINITY);
    for c in candidates {
        let p = rgb(&c).expect("candidate is valid");
        let near = used
            .iter()
            .map(|u| dist(p, *u))
            .fold(f64::INFINITY, f64::min);
        if near > best.1 {
            best = (c, near);
        }
    }
    best.0
}

impl Db {
    fn top_level_colors(&self) -> Result<Vec<String>> {
        let mut stmt = self.conn.prepare(
            "SELECT color FROM tag WHERE deleted_at IS NULL AND parent_id IS NULL \
             AND color IS NOT NULL",
        )?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Stores a default color on a top-level tag that has none.
    pub(crate) fn assign_color(&self, id: i64, name: &str) -> Result<()> {
        let used = self.top_level_colors()?;
        let named = NAMED
            .iter()
            .find(|(n, _)| n.eq_ignore_ascii_case(name))
            .map(|(_, i)| PALETTE[*i])
            .filter(|c| !used.iter().any(|u| u.eq_ignore_ascii_case(c)));
        let color = named.map_or_else(|| most_distinct(&used), str::to_string);
        self.conn.execute(
            "UPDATE tag SET color = ?1 WHERE id = ?2 AND color IS NULL",
            params![color, id],
        )?;
        Ok(())
    }

    /// One time only (marker in `meta`): tags that share a color with a more used
    /// tag get a new, distinct one. The most used tag of each color keeps it, so
    /// nothing that is already distinct changes.
    pub fn rechoose_duplicate_colors_once(&self) -> Result<usize> {
        const KEY: &str = "colors_rechosen_v1";
        let done: Option<String> = self
            .conn
            .query_row("SELECT value FROM meta WHERE key = ?1", [KEY], |r| r.get(0))
            .ok();
        if done.is_some() {
            return Ok(0);
        }
        self.writable()?;
        let mut stmt = self.conn.prepare(
            "SELECT id, color FROM tag WHERE deleted_at IS NULL AND color IS NOT NULL \
             ORDER BY use_count DESC, id",
        )?;
        let all: Vec<(i64, String)> = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<rusqlite::Result<_>>()?;
        drop(stmt);
        let mut kept: Vec<String> = Vec::new();
        let mut dups: Vec<i64> = Vec::new();
        for (id, color) in all {
            if kept.iter().any(|k| k.eq_ignore_ascii_case(&color)) {
                dups.push(id);
            } else {
                kept.push(color);
            }
        }
        for id in &dups {
            let color = most_distinct(&kept);
            self.conn.execute(
                "UPDATE tag SET color = ?1 WHERE id = ?2",
                params![color, id],
            )?;
            kept.push(color);
        }
        self.conn.execute(
            "INSERT INTO meta (key, value) VALUES (?1, '1')
             ON CONFLICT (key) DO UPDATE SET value = excluded.value",
            [KEY],
        )?;
        Ok(dups.len())
    }

    /// Stores a color on a person that has none, distinct from the other persons.
    pub(crate) fn assign_person_color(&self, id: i64) -> Result<()> {
        let mut stmt = self
            .conn
            .prepare("SELECT color FROM person WHERE deleted_at IS NULL AND color IS NOT NULL")?;
        let used: Vec<String> = stmt
            .query_map([], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        drop(stmt);
        self.conn.execute(
            "UPDATE person SET color = ?1 WHERE id = ?2 AND color IS NULL",
            params![most_distinct(&used), id],
        )?;
        Ok(())
    }

    /// Gives every person without a color one (after the upgrade that added it).
    pub fn assign_missing_person_colors(&self) -> Result<()> {
        self.writable()?;
        let mut stmt = self
            .conn
            .prepare("SELECT id FROM person WHERE color IS NULL ORDER BY id")?;
        let todo: Vec<i64> = stmt
            .query_map([], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        drop(stmt);
        for id in todo {
            self.assign_person_color(id)?;
        }
        Ok(())
    }

    /// Gives every live top-level tag without a color its default. Runs once
    /// after an upgrade and does nothing when all are colored. Own colors are
    /// never touched.
    pub fn assign_missing_colors(&self) -> Result<()> {
        self.writable()?;
        let mut stmt = self.conn.prepare(
            "SELECT id, name FROM tag WHERE deleted_at IS NULL AND parent_id IS NULL \
             AND color IS NULL ORDER BY id",
        )?;
        let todo: Vec<(i64, String)> = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<rusqlite::Result<_>>()?;
        drop(stmt);
        for (id, name) in todo {
            self.assign_color(id, &name)?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empty_gives_first() {
        assert_eq!(most_distinct(&[]), PALETTE[0]);
    }

    #[test]
    fn avoids_used() {
        let used = vec![PALETTE[0].to_string()];
        assert_ne!(most_distinct(&used), PALETTE[0]);
    }

    #[test]
    fn all_used_is_stable() {
        let used: Vec<String> = PALETTE.iter().map(|s| s.to_string()).collect();
        assert_eq!(most_distinct(&used), most_distinct(&used));
    }

    #[test]
    fn beyond_the_swatches_stays_distinct() {
        let mut used: Vec<String> = Vec::new();
        for _ in 0..20 {
            let c = most_distinct(&used);
            assert!(!used.contains(&c), "{c} picked twice");
            used.push(c);
        }
    }
}
