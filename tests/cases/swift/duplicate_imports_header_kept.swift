// Copyright 2024 Foo Inc.
// Licensed under MIT
import A
@testable import A
// B is for the parser.
import B
import C
import B // dup
/* C again */ import C

let x = 1
