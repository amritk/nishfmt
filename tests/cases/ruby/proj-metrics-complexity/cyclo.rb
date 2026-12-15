# frozen_string_literal: true

# Metrics/CyclomaticComplexity at Max 2.
class Cyclo
  # rubocop:disable Metrics/CyclomaticComplexity
  def under
    one
  end
  # rubocop:enable Metrics/CyclomaticComplexity

  # rubocop:disable Metrics/CyclomaticComplexity
  def at_max(a)
    one while a
  end
  # rubocop:enable Metrics/CyclomaticComplexity

  # rubocop:disable Metrics/CyclomaticComplexity
  def over(a, b)
    one while a
    two while b
  end
  # rubocop:enable Metrics/CyclomaticComplexity

  # rubocop:disable Metrics/CyclomaticComplexity
  def allowed_cyclo(a, b)
    one while a
    two while b
  end
  # rubocop:enable Metrics/CyclomaticComplexity

  # rubocop:disable Metrics/CyclomaticComplexity
  def this_cyclo_ok(a, b)
    one while a
    two while b
  end
  # rubocop:enable Metrics/CyclomaticComplexity

  # rubocop:disable Metrics/CyclomaticComplexity
  define_method("cyclo_ok") do |a, b|
    one while a
    two while b
  end
  # rubocop:enable Metrics/CyclomaticComplexity

  # rubocop:disable Metrics/CyclomaticComplexity
  def cyclo_ok_not(a, b)
    one while a
    two while b
  end
  # rubocop:enable Metrics/CyclomaticComplexity
end
