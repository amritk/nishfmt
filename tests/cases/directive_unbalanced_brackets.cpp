#pragma omp parallel for simd linear ( // expected-error {{expected expression}}
#pragma omp parallel for ordered(1)) // expected-warning {{extra tokens}}
#pragma foo(  bar
#if defined(A
int a;
#elif (B))
int b;
#endif
void f() {
  #pragma omp parallel for schedule (auto
  for (;;)
    ;
}
