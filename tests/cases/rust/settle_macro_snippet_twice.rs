// The same call twice, the second a block deeper: each call's text is read
// where that call is in the output, not where the other's rewrite is.
fn sample() {
    client.entries().bulk_set_by(MultiEntryProperties::new().with_events(vec![EntryPropertiesForMultiUpdate::new().with_entry_id(1000).with_properties(std::collections::BTreeMap::from([("myProperty".to_string(), ValueNode::new())])), EntryPropertiesForMultiUpdate::new().with_entry_id(1001).with_properties(std::collections::BTreeMap::from([("myOtherProperty".to_string(), ValueNode::new())]))])).send().await?;
    if again {
        client.entries().bulk_set_by(MultiEntryProperties::new().with_events(vec![EntryPropertiesForMultiUpdate::new().with_entry_id(1000).with_properties(std::collections::BTreeMap::from([("myProperty".to_string(), ValueNode::new())])), EntryPropertiesForMultiUpdate::new().with_entry_id(1001).with_properties(std::collections::BTreeMap::from([("myOtherProperty".to_string(), ValueNode::new())]))])).send().await?;
    }
}
