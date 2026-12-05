// In an async function, `await` before `in` starts an await expression, not
// the loop variable.
Future<void> f(List<int> xs) async { for (await  in xs) {} }
