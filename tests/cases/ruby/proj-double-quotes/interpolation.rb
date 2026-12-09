# frozen_string_literal: true

name = 'nish'
plain = "Hello #{name}"
literal = "x #{'y'}"
ternary = "x #{name == 'a' ? 'b' : 'c'}"
call = "#{name.tr('a', 'b')} done"
symbol = :"sym #{name + 'x'}"
regexp = /re #{name + 'x'}/
nested = "outer #{"inner #{name + 'z'}"}"
command = `echo #{name + 'q'}`
already = "keep #{"this"}"
puts plain, literal, ternary, call, symbol, regexp, nested, command, already
