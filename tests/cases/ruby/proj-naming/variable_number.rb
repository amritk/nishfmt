# frozen_string_literal: true

# Wire-style names: snake_case numbering.
class Packet
  def initialize
    @section_1 = 1 # rubocop:disable Naming/VariableNumber
    @section2 = 2 # rubocop:disable Naming/VariableNumber
    @wire1 = 3 # rubocop:disable Naming/VariableNumber
    @capture3 = 4 # rubocop:disable Naming/VariableNumber
    @port8 = 5 # rubocop:disable Naming/VariableNumber
    @addr9 = 6 # rubocop:disable Naming/VariableNumber
  end

  def frame2 # rubocop:disable Naming/VariableNumber
    :item2 # rubocop:disable Naming/VariableNumber
  end

  def route(addr4, host5) # rubocop:disable Naming/VariableNumber
    [addr4, host5]
  end

  def lookup(addr6) # rubocop:disable Naming/VariableNumber
    addr6
  end
end
