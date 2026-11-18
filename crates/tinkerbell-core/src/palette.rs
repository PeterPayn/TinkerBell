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

/// The palette color whose nearest used color is farthest away (max-min
/// distance). Ties go to palette order. With nothing in use: the first color.
pub fn most_distinct(used: &[String]) -> &'static str {
    let used: Vec<[f64; 3]> = used.iter().filter_map(|c| rgb(c)).collect();
    let mut best = (PALETTE[0], f64::NEG_INFINITY);
    for c in PALETTE {
        let p = rgb(c).expect("palette is valid");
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
        let color = named.unwrap_or_else(|| most_distinct(&used));
        self.conn.execute(
            "UPDATE tag SET color = ?1 WHERE id = ?2 AND color IS NULL",
            params![color, id],
        )?;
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
}
