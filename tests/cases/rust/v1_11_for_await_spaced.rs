// rustfmt 1.11.0 finds `for` and `await` one at a time, keeping what lies
// between them (1.10.0 panicked unless they were one space apart).
async fn f() {
    for  await x in s { y(x); }
    for
        await x in s { y(x); }
    for /* c */ await x in s { y(x); }
    for // c
    await x in s { y(x); }
    'a: for   await x in s { y(x); }
}
