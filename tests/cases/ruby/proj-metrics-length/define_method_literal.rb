# frozen_string_literal: true

# MethodLength raises on these names: nil has no value, and
# AllowedPatterns cannot match an Integer.
define_method(nil) do
  x  = 1
  x
end

define_method(1) do
  y = 1
  y
end
