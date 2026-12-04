void h(int &x) try { x += 1; } catch (...) { x -= 1; }
struct A {
  ~A() try { f(); } catch (...) { fence(); }
};
int  g() try { return 1; } catch (int) { return 2; }
