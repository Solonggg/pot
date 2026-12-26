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

fn take_json_str(s: &str) -> Option<(String, &str)> {
    let rest = s.trim_start().strip_prefix('"')?;
    let mut out = String::new();
    let mut chars = rest.char_indices();
    while let Some((idx, ch)) = chars.next() {
        if ch == '"' {
            return Some((out, &rest[idx + 1..]));
        }
        if ch == '\\' {
            let (_, esc) = chars.next()?;
            match esc {
                '"' => out.push('"'),
                '\\' => out.push('\\'),
                '/' => out.push('/'),
                'n' => out.push('\n'),
                'r' => out.push('\r'),
                't' => out.push('\t'),
                'u' => {
                    let start = idx + 2;
                    let hex = rest.get(start..start + 4)?;
                    if let Ok(code) = u32::from_str_radix(hex, 16) {
                        if let Some(c) = char::from_u32(code) {
                            out.push(c);
                        }
                    }
                    for _ in 0..4 {
                        chars.next();
                    }
                }
                other => out.push(other),
            }
        } else {
            out.push(ch);
        }
    }
    None
}

fn find_array_body<'a>(line: &'a str, key: &str) -> Option<&'a str> {
    let needle = format!("\"{}\"", key);
    let mut search = line;
    while let Some(idx) = search.find(&needle) {
        let rest = &search[idx + needle.len()..];
        let trimmed = rest.trim_start();
        if let Some(after_colon) = trimmed.strip_prefix(':') {
            if let Some(after_bracket) = after_colon.trim_start().strip_prefix('[') {
                return Some(after_bracket);
            }
        }
        search = rest;
    }
    None
}

/// 解析 `key:[[12,"tag"],...]` 形式的整数-字符串二元组数组。
pub fn parse_i32_str_pairs(line: &str, key: &str) -> Vec<(i32, String)> {
    let mut out = Vec::new();
    let Some(mut rest) = find_array_body(line, key) else {
        return out;
    };
    loop {
        rest = rest.trim_start();
        if rest.is_empty() || rest.starts_with(']') {
            break;
        }
        let Some(after_open) = rest.strip_prefix('[') else {
            break;
        };
        let num_s = after_open.trim_start();
        let num_end = num_s
            .find(|c: char| !(c.is_ascii_digit() || c == '-'))
            .unwrap_or(num_s.len());
        let Ok(num) = num_s[..num_end].parse::<i32>() else {
            break;
        };
        let Some(after_comma) = num_s[num_end..].trim_start().strip_prefix(',') else {
            break;
        };
        let Some((val, after_val)) = take_json_str(after_comma) else {
            break;
        };
        let Some(after_close) = after_val.trim_start().strip_prefix(']') else {
            break;
        };
        out.push((num, val));
        rest = after_close.trim_start();
        if let Some(next) = rest.strip_prefix(',') {
            rest = next;
        } else {
            break;
        }
    }
    out
}

/// 解析 `key:[["id","tag"],...]` 形式的字符串-字符串二元组数组。
pub fn parse_str_str_pairs(line: &str, key: &str) -> Vec<(String, String)> {
    let mut out = Vec::new();
    let Some(mut rest) = find_array_body(line, key) else {
        return out;
    };
    loop {
        rest = rest.trim_start();
        if rest.is_empty() || rest.starts_with(']') {
            break;
        }
        let Some(after_open) = rest.strip_prefix('[') else {
            break;
        };
        let Some((k, after_k)) = take_json_str(after_open) else {
            break;
        };
        let Some(after_comma) = after_k.trim_start().strip_prefix(',') else {
            break;
        };
        let Some((v, after_v)) = take_json_str(after_comma) else {
            break;
        };
        let Some(after_close) = after_v.trim_start().strip_prefix(']') else {
            break;
        };
        out.push((k, v));
        rest = after_close.trim_start();
        if let Some(next) = rest.strip_prefix(',') {
            rest = next;
        } else {
            break;
        }
    }
    out
}

/// 解析 `key:[[wx,wy,gx,gy,"label"],...]` 形式的书签目标数组。
pub fn parse_bookmark_targets(line: &str, key: &str) -> Vec<(f32, f32, i32, i32, String)> {
    fn take_num<'a>(s: &'a str) -> Option<(f64, &'a str)> {
        let s = s.trim_start();
        let end = s
            .find(|c: char| !(c.is_ascii_digit() || c == '-' || c == '+' || c == '.' || c == 'e' || c == 'E'))
            .unwrap_or(s.len());
        let val = s[..end].parse::<f64>().ok()?;
        Some((val, &s[end..]))
    }

    let mut out = Vec::new();
    let Some(mut rest) = find_array_body(line, key) else {
        return out;
    };
    loop {
        rest = rest.trim_start();
        if rest.is_empty() || rest.starts_with(']') {
            break;
        }
        let Some(s0) = rest.strip_prefix('[') else {
            break;
        };
        let Some((wx, r1)) = take_num(s0) else { break };
        let Some(r1) = r1.trim_start().strip_prefix(',') else { break };
        let Some((wy, r2)) = take_num(r1) else { break };
        let Some(r2) = r2.trim_start().strip_prefix(',') else { break };
        let Some((gx, r3)) = take_num(r2) else { break };
        let Some(r3) = r3.trim_start().strip_prefix(',') else { break };
        let Some((gy, r4)) = take_num(r3) else { break };
        let Some(r4) = r4.trim_start().strip_prefix(',') else { break };
        let Some((label, r5)) = take_json_str(r4) else { break };
        let Some(after_close) = r5.trim_start().strip_prefix(']') else { break };
        out.push((wx as f32, wy as f32, gx.round() as i32, gy.round() as i32, label));
        rest = after_close.trim_start();
        if let Some(next) = rest.strip_prefix(',') {
            rest = next;
        } else {
            break;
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
    fn parses_search_tags_pairs_with_cjk_and_escapes() {
        let line = r#"{"cmd":"search_tags","recruits":[[43,"星詛咒黎戟兵招"],[100,"血縛弓箭手招"]],"troops":[["Vampire/ExecratusSpear","星詛咒黎戟兵招"]],"rewards":[["Mageblood","星魔血藏"],["Unicode","\u661f\u795e\u8056\u77f3\u85cf"]]}"#;
        assert_eq!(
            parse_i32_str_pairs(line, "recruits"),
            vec![(43, "星詛咒黎戟兵招".to_string()), (100, "血縛弓箭手招".to_string())]
        );
        assert_eq!(
            parse_str_str_pairs(line, "troops"),
            vec![("Vampire/ExecratusSpear".to_string(), "星詛咒黎戟兵招".to_string())]
        );
        assert_eq!(
            parse_str_str_pairs(line, "rewards"),
            vec![
                ("Mageblood".to_string(), "星魔血藏".to_string()),
                ("Unicode".to_string(), "星神聖石藏".to_string()),
            ]
        );
        assert!(parse_str_str_pairs(r#"{"cmd":"search_tags","rewards":[]}"#, "rewards").is_empty());
    }

    #[test]
    fn parses_bookmark_targets_array() {
        let line = r#"{"cmd":"bookmark","mode":"camera-write","targets":[[3510.5,760.25,44,-27,"魔血 ~185D"],[-120,400,-90,343,"戟兵[老兵]"]]}"#;
        let targets = parse_bookmark_targets(line, "targets");
        assert_eq!(targets.len(), 2);
        assert_eq!(targets[0], (3510.5, 760.25, 44, -27, "魔血 ~185D".to_string()));
        assert_eq!(targets[1], (-120.0, 400.0, -90, 343, "戟兵[老兵]".to_string()));
    }

    #[test]
    fn escapes_json_strings() {
        assert_eq!(escape_json("a\"b\\c\n"), "a\\\"b\\\\c\\n");
    }
}
