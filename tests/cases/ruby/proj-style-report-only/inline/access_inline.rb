# frozen_string_literal: true

# Modifiers under the inline style.
class InlineModifiers
  # rubocop:disable Style/AccessModifierDeclarations
  private def g  = 1
  # rubocop:enable Style/AccessModifierDeclarations

  # rubocop:disable Style/AccessModifierDeclarations
  protected
  # rubocop:enable Style/AccessModifierDeclarations

  def h = 2

  # rubocop:disable Style/AccessModifierDeclarations
  private
  # rubocop:enable Style/AccessModifierDeclarations

  def i = puts 3

  # rubocop:disable Style/AccessModifierDeclarations
  public
  # rubocop:enable Style/AccessModifierDeclarations

  def j = [1].each do |k|
    k
  end

  # rubocop:disable Style/AccessModifierDeclarations
  private
  # rubocop:enable Style/AccessModifierDeclarations

  attr_reader :z
end
