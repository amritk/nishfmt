# frozen_string_literal: true

require 'json'
# rubocop:disable Lint/DuplicateRequire
require 'json'
# rubocop:enable Lint/DuplicateRequire

# rubocop:disable Style/MultilineBlockChain
[1].map do |x|
  x  + 1
end.each do |y|
  puts y
end
# rubocop:enable Style/MultilineBlockChain

# rubocop:disable Lint/BooleanSymbol
puts :true
# rubocop:enable Lint/BooleanSymbol
