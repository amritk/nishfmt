// rustfmt writes the first statement as it is (no rewrite of its `vec!`
// fits), so that call's text in the output is its text in the source; the
// second statement settles only on rustfmt's second run.
async fn smoke() -> Result<(), Error> {
    client.documents().create_many(CreateManyRequest::new().with_documents(vec![Document::new().with_body("a document body that is a good deal longer than the one hundred and twenty columns any line of this file may take up"), Document::new().with_body("short")])).send().await?;
    client.entries().bulk_set_by(MultiEntryProperties::new().with_events(vec![EntryPropertiesForMultiUpdate::new().with_entry_id(1000).with_properties(std::collections::BTreeMap::from([("myProperty".to_string(), ValueNode::new())])), EntryPropertiesForMultiUpdate::new().with_entry_id(1001).with_properties(std::collections::BTreeMap::from([("myOtherProperty".to_string(), ValueNode::new())]))])).send().await?;
    Ok(())
}
