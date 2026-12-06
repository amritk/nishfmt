namespace a {
#if A
void f() {
#else
void f();
void g() {
}
#endif
}
int y;
int z;
} // done with a, see the note above
