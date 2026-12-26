//! 极简零依赖 NDJSON 序列化与命令解析器（供 Main ↔ pot-atlas-probe stdio 协议使用）。
//! author: wangjie

pub fn escape_json(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 4);
    for ch in s.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                out.push_str(&format!("\\u{:04x}", c as u32));
            }
            c => out.push(c),
        }
    }
    out
}

pub fn json_str(s: &str) -> String {
    format!("\"{}\"", escape_json(s))
}

pub fn json_opt_str(v: Option<&str>) -> String {
    match v {
        Some(s) => json_str(s),
        None => "null".to_string(),
    }
}

pub fn json_opt_f32(v: Option<f32>) -> String {
    match v {
        Some(n) if n.is_finite() => format!("{:.2}", n),
        _ => "null".to_string(),
    }
}

pub fn json_opt_i32(v: Option<i32>) -> String {
    match v {
        Some(n) => n.to_string(),
        None => "null".to_string(),
    }
}

/// 从简单平铺 JSON 对象行中提取字段字符串（仅用于探针命令输入）。
pub fn parse_str_field(line: &str, key: &str) -> Option<String> {
    let needle = format!("\"{}\"", key);
    let idx = line.find(&needle)?;
    let rest = &line[idx + needle.len()..];
    let colon = rest.find(':')?;
    let after = rest[colon + 1..].trim_start();
    if !after.starts_with('"') {
        return None;
    }
    let mut out = String::new();
    let mut esc = false;
    for ch in after[1..].chars() {
        if esc {
            match ch {
                'n' => out.push('\n'),
                'r' => out.push('\r'),
                't' => out.push('\t'),
                '"' => out.push('"'),
                '\\' => out.push('\\'),
                c => out.push(c),
            }
            esc = false;
        } else if ch == '\\' {
            esc = true;
        } else if ch == '"' {
            return Some(out);
        } else {
            out.push(ch);
        }
    }
    None
}

pub fn parse_f64_field(line: &str, key: &str) -> Option<f64> {
    let needle = format!("\"{}\"", key);
    let idx = line.find(&needle)?;
    let rest = &line[idx + needle.len()..];
    let colon = rest.find(':')?;
    let after = rest[colon + 1..].trim_start();
    let end = after
        .find(|c: char| !(c.is_ascii_digit() || c == '-' || c == '+' || c == '.' || c == 'e' || c == 'E'))
        .unwrap_or(after.len());
    after[..end].parse::<f64>().ok()
}

pub fn parse_bool_field(line: &str, key: &str) -> Option<bool> {
    let needle = format!("\"{}\"", key);
    let idx = line.find(&needle)?;
    let rest = &line[idx + needle.len()..];
    let colon = rest.find(':')?;
    let after = rest[colon + 1..].trim_start();
    if after.starts_with("true") {
        Some(true)
    } else if after.starts_with("false") {
        Some(false)
    } else {
        None
    }
}

/// 解析 `"grids":[[gx,gy],...]` 整数网格坐标对列表（供 30fps 高价值图钉锁钉追踪）。
pub fn parse_grid_pairs_field(line: &str, key: &str) -> Vec<(i32, i32)> {
    let mut out = Vec::new();
    let needle = format!("\"{}\"", key);
    let Some(idx) = line.find(&needle) else { return out; };
    let rest = &line[idx + needle.len()..];
    let Some(colon) = rest.find(':') else { return out; };
    let after = rest[colon + 1..].trim_start();
    if !after.starts_with('[') {
        return out;
    }
    let bytes = after.as_bytes();
    let mut i = 1usize;
    let mut depth = 1i32;
    while i < bytes.len() && depth > 0 {
        match bytes[i] {
            b'[' => {
                depth += 1;
                i += 1;
                if depth == 2 {
                    let start = i;
                    while i < bytes.len() && bytes[i] != b']' {
                        i += 1;
                    }
                    if let Ok(inner) = std::str::from_utf8(&bytes[start..i]) {
                        let mut parts = inner.split(',');
                        if let (Some(a), Some(b)) = (parts.next(), parts.next()) {
                            if let (Ok(gx), Ok(gy)) = (a.trim().parse::<i32>(), b.trim().parse::<i32>()) {
                                out.push((gx, gy));
                            }
                        }
                    }
                }
            }
            b']' => {
                depth -= 1;
                i += 1;
            }
            _ => i += 1,
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_jump_command_fields() {
        let line = r#"{"cmd":"jump","mode":"safe-drag","worldX":3560.5,"worldY":-620.25,"allowWrite":false}"#;
        assert_eq!(parse_str_field(line, "cmd").as_deref(), Some("jump"));
        assert_eq!(parse_str_field(line, "mode").as_deref(), Some("safe-drag"));
        assert_eq!(parse_f64_field(line, "worldX"), Some(3560.5));
        assert_eq!(parse_f64_field(line, "worldY"), Some(-620.25));
        assert_eq!(parse_bool_field(line, "allowWrite"), Some(false));
    }

    #[test]
    fn escapes_json_strings() {
        assert_eq!(escape_json("a\"b\\c\n"), "a\\\"b\\\\c\\n");
    }

    #[test]
    fn parses_grid_pairs() {
        let line = r#"{"cmd":"watch_pins","grids":[[61,289],[-40,193],[8,7]]}"#;
        assert_eq!(parse_grid_pairs_field(line, "grids"), vec![(61, 289), (-40, 193), (8, 7)]);
    }
}
