# frozen_string_literal: true

# normalcase over the parent's snake_case.
class Numbers
  def initialize
    @section1 = 1 # rubocop:disable Naming/VariableNumber
    @section_1 = 2 # rubocop:disable Naming/VariableNumber
  end
end
