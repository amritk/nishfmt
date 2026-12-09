// rustfmt cannot lay out the `vec!` the overflowed argument ends in, so it
// falls back to the macro call's text as written: one long line on the first
// run, which does not fit, and the first run's wrapped lines on the second,
// which do. nishfmt gives the second run's output, which a third leaves.
fn sample() {
    client.entries().bulk_set_by(MultiEntryProperties::new().with_events(vec![EntryPropertiesForMultiUpdate::new().with_entry_id(1000).with_properties(std::collections::BTreeMap::from([("myProperty".to_string(), ValueNode::new())])), EntryPropertiesForMultiUpdate::new().with_entry_id(1001).with_properties(std::collections::BTreeMap::from([("myOtherProperty".to_string(), ValueNode::new())]))])).send().await?;
}
