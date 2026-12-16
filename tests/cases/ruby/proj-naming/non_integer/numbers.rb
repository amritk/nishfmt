# frozen_string_literal: true

# Numbers without an integer suffix.
class Numbers
  def initialize
    @section1 = 1 # rubocop:disable Naming/VariableNumber
    @section_1 = 2 # rubocop:disable Naming/VariableNumber
    @_1 = 3 # rubocop:disable Naming/VariableNumber
    @plain = 4 # rubocop:disable Naming/VariableNumber
  end

  def frame2 # rubocop:disable Naming/VariableNumber
    :item2 # rubocop:disable Naming/VariableNumber
  end
end
