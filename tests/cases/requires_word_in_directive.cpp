#pragma omp requires unified_shared_memory
#pragma omp requires atomic_default_mem_order(seq_cst)
#define  requires 1
void f() {
#pragma omp requires reverse_offload
}
#define REQ requires true
#define  requires 1
#define X(a) template <class T> requires C<T> void f();
#if requires
#endif
