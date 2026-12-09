# frozen_string_literal: true

text = String.new
list = Array.new
map = Hash.new
char = ?x
redundant = "#{text}"
concat = 'a' + list.to_s + 'c'
literal = "x #{'lit'} #{nil}"
format_call = format('%s', text)
frozen = 'abc'.freeze
array = ['a', 'b', 'c']
puts text, list, map, char, redundant, concat, literal, format_call, frozen, array
