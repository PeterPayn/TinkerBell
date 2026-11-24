//! System words (#44, #45). Typed as a tag they switch a system tag (a flag, the due
//! date, the repeat rule); they are never the name of a personal tag. The same list
//! lives in the UI (`ui/src/lib/spark.ts`) and in Pocket (`phone/compose.js`); the
//! shared cases in `tools/system-words.json` keep the three the same.

/// Whole words, compared without case. `inbox` is the old name of `review`.
pub const SYSTEM_WORDS: &[&str] = &["important", "private", "review", "inbox"];
/// Prefixes, compared without case: `due:fri`, `every:mon`.
pub const SYSTEM_PREFIXES: &[&str] = &["due:", "every:"];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SystemWord {
    Important,
    Private,
    Review,
    Due,
    Every,
}

impl SystemWord {
    /// The chip that sets it, for the error text.
    pub fn chip(self) -> &'static str {
        match self {
            SystemWord::Important => "Important",
            SystemWord::Private => "Private",
            SystemWord::Review => "Review",
            SystemWord::Due => "Due",
            SystemWord::Every => "Repeat",
        }
    }
}

/// The system word a tag name stands for, with or without a leading `#`.
pub fn system_word(name: &str) -> Option<SystemWord> {
    let n = name.trim().trim_start_matches('#').to_lowercase();
    match n.as_str() {
        "important" => Some(SystemWord::Important),
        "private" => Some(SystemWord::Private),
        "review" | "inbox" => Some(SystemWord::Review),
        _ if n.starts_with("due:") => Some(SystemWord::Due),
        _ if n.starts_with("every:") => Some(SystemWord::Every),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(serde::Deserialize)]
    struct Cases {
        system: Vec<(String, String)>,
        personal: Vec<String>,
    }

    #[test]
    fn shared_cases() {
        let cases: Cases =
            serde_json::from_str(include_str!("../../../tools/system-words.json")).unwrap();
        for (word, kind) in &cases.system {
            let got = system_word(word).unwrap_or_else(|| panic!("{word} is a system word"));
            assert_eq!(format!("{got:?}").to_lowercase(), *kind, "{word}");
        }
        for word in &cases.personal {
            assert_eq!(system_word(word), None, "{word}");
        }
    }
}
