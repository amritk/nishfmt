#pragma omp declare reduction(my_add : int : omp_out += omp_in)
#pragma omp declare reduction(my_add:int:omp_out += omp_in)
#pragma omp parallel for linear(B::ib:B:bfoo())
#pragma omp parallel for linear(z:B:ib)
#pragma omp parallel for linear(z : B : ib)
#pragma omp scope private(c) allocate(allocator(omp_cgroup_mem_alloc:)
#pragma omp scope private(c) allocate(allocator(omp_cgroup_mem_alloc : x)
#pragma omp scope private(a) allocate(align, allocator:)
#pragma omp target map(to : i) depend(in:a,b)
#pragma omp target map(to: a[0:N]) x(a:1)
#pragma omp target map(to: a[i:N:2])
void f() {
  FOO(a : b);
  FOO(a:b:c);
  FOO(a : b : c);
  FOO(x:);
  FOO(x:, y);
  FOO(1:2:3);
  FOO(a::b:c:d);
  FOO(x:y, z);
  FOO(int:y:z);
}
void f() {
  FOO(a:1);
  FOO(a[b:c]);
  FOO(a /* c */ : b, d);
  FOO(this:x:y);
  FOO((a):b:c);
  FOO(a:b:);
  FOO(a:b c:d);
  x[a:b];
  FOO(a:b:c, d:e);
}
struct S {
  int x : 3;
  FOO(a:b:c);
};
