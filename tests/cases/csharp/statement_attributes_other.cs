class C
{
    void M(bool x)
    {
        int a = 0;

        // lead
        [A] /* in */ [B]
        return;
        [A] { M(x); }
        if (x) [A] { M(x); }
        if (x) M(x); else [A] if (x) M(x);
        for (;;) [A] for (;;) M(x);
        foreach (var q in a) [A] foreach (var r in q) M(x);
        while (x) [A] while (x) M(x);
        using (a) [A] using (a) M(x);
        L: [A] M(x);
        switch (a) { case 1: [A] { break; } case 2: [A] break; }
        [A] lock (a) { }
        [A] throw null;
        [A] yield return 1;
        [A] ;
        [A] do M(x); while (x);
        [A] x++;
        [A] void F() { }
        [A] try { } finally { }
        [A] checked { }
        [A] unsafe { }
        [A] fixed (int* p = a) { }
        [A] goto L;
        [A] break;
        [A] continue;
        [A] switch (a) { }
    }
}
