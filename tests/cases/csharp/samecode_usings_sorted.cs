// A header comment.
using System.Text;
using System;
#if DEBUG
using System.Diagnostics;
#else
using Foo.Release;
#endif
using Newtonsoft.Json;
#if HAVE_LINQ
using System.Linq;
#endif
using static System.Math;
using Alias = System.Collections.Generic.List<int>;
using System.IO; // a trailing comment

namespace N
{
    using Zeta;
    // a comment on Alpha
    using Alpha;

    class C { }
}
