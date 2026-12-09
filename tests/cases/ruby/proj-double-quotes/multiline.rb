# frozen_string_literal: true

two_lines = 'line one
line two'
with_quotes = 'has "quotes"
over two lines'
mixed = 'single' \
        "double"
reversed = "double" \
           'single'
three = 'x' \
        'y' \
        'z'
puts two_lines, with_quotes, mixed, reversed, three
