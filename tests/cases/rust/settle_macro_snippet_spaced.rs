// `vec !` with a space, here and in the call below, is `vec!` in rustfmt's
// output: the call is found by its name all the same.
fn a() { let x = vec ![1, 2]; }
fn sample() {
    client.entries().bulk_set_by(MultiEntryProperties::new().with_events(vec ![EntryPropertiesForMultiUpdate::new().with_entry_id(1000).with_properties(std::collections::BTreeMap::from([("myProperty".to_string(), ValueNode::new())])), EntryPropertiesForMultiUpdate::new().with_entry_id(1001).with_properties(std::collections::BTreeMap::from([("myOtherProperty".to_string(), ValueNode::new())]))])).send().await?;
}
