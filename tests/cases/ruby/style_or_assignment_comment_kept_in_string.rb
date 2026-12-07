# frozen_string_literal: true

value = nil
label = "a
b" + (value = value || # default
      2).to_s
other = nil
puts <<~FIRST, <<~SECOND
  a
FIRST
  #{other = other || # fallback
  4}
SECOND
puts label, value, other
