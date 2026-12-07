# frozen_string_literal: true

total = 1
label = "a
b" + (total = total + # plus two
      2).to_s
puts <<~TEXT
  a
  #{total = total * # times three
  3}
TEXT
puts label, total
