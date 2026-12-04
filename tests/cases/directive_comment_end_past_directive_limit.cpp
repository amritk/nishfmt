void f() {
  #pragma omp cancel                                                                                                     \
    parallel if (cancel : argc) if (argc) // expected-error {{no more 'if' clause is allowed}} expected-note {{previous
                                          // clause with directive name modifier specified here}}
  #pragma omp cancel                                                                                                     \
    parallel if (cancel : argc) if (argc) // expected-error {{no more 'if' clause is allowed}} expected-note {{previous
  f();
}
#pragma omp critical(x) // expected-error {{expected identifier}} expected-error {{expected ')'}} expected-note {{to match this '('}}
