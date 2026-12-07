# encoding: utf-8
# frozen_string_literal: true

p 0

#

p 0 # todo: tidy this up
x = 1 # note here # rubocop:disable Style/StringLiterals
p x
# rubocop:disable Style/StringLiterals -- because reasons
p 2
# rubocop:enable Style/StringLiterals
=begin
a block comment
=end
class A
  attr_reader :a # first
  attr_reader :b # second
end
y = if x # cond
  1
end
p y
