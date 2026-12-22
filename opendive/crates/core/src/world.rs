//! What counts as a change. A moved window or a blinking cursor does not, so nothing is thought about again for it.
use opendive_protocol::{Node, Snapshot};
use std::hash::{DefaultHasher, Hash, Hasher};

pub fn state_hash(s: &Snapshot) -> u64 {
    let mut h = DefaultHasher::new();
    (s.window.handle, &s.window.title).hash(&mut h);
    for n in &s.nodes {
        (&n.key, n.role, &n.name, &n.value, n.on, n.enabled).hash(&mut h);
    }
    h.finish()
}

/// Names of what appeared or changed, for a model that already knows the rest.
pub fn changes<'a>(old: &Snapshot, new: &'a Snapshot) -> Vec<&'a Node> {
    use std::collections::HashMap;
    let before: HashMap<(&str, &str), &Node> = old.nodes.iter().map(|n| ((n.key.as_str(), n.name.as_str()), n)).collect();
    new.nodes
        .iter()
        .filter(|n| match before.get(&(n.key.as_str(), n.name.as_str())) {
            None => true,
            Some(o) => o.value != n.value || o.on != n.on || o.enabled != n.enabled,
        })
        .collect()
}
