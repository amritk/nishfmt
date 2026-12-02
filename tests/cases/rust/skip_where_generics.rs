// rustc rejects this; rustfmt fails on it.
fn  foo<T>( ) where <T>::Item: ToString, T: Iterator { }
