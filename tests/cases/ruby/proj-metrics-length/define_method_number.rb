# frozen_string_literal: true

# MethodLength raises on these names: AllowedPatterns cannot match a
# Rational or a Complex.
define_method(1r) do
  x  = 1
  x
end

define_method(1i) do
  y = 1
  y
end
