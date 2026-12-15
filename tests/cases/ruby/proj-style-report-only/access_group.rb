# frozen_string_literal: true

# Modifiers declared after their methods.
class Modifiers
  attr_reader :x

  def a  = 1
  def b = 2
  def c = 3
  def d = 4

  # rubocop:disable Style/AccessModifierDeclarations
  private :a
  # rubocop:enable Style/AccessModifierDeclarations

  # rubocop:disable Style/AccessModifierDeclarations
  protected :b
  # rubocop:enable Style/AccessModifierDeclarations

  # rubocop:disable Style/AccessModifierDeclarations
  protected :c
  # rubocop:enable Style/AccessModifierDeclarations

  # rubocop:disable Style/AccessModifierDeclarations
  public :d
  # rubocop:enable Style/AccessModifierDeclarations

  # rubocop:disable Style/AccessModifierDeclarations
  public :missing
  # rubocop:enable Style/AccessModifierDeclarations

  # rubocop:disable Style/AccessModifierDeclarations
  private attr_reader :y
  # rubocop:enable Style/AccessModifierDeclarations

  # rubocop:disable Style/AccessModifierDeclarations
  private alias_method :e, :a
  # rubocop:enable Style/AccessModifierDeclarations
end
