class C
{
    void M()
    {
        [Obsolete]  void Local() { }
        [A]  label: M();
        [B]  try { M(); } finally { }
    }
}
