// The analyzer reads no `?` on `void` as a supertype; dart_style drops it,
// and its check of the output throws.
class A  with void? {}
