# frozen_string_literal: true

module Fixtures
  def self.define_deep(&inned_block)
    define_method 'deep' do |v|
      # should yield to inner_block
      yield v
    end
  end

  def each_item
    items.each { |x| yield x } # pass each on
  end
end
