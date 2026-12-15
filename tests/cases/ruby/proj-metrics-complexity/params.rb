# frozen_string_literal: true

# Metrics/ParameterLists at Max 2, keywords not counted, at most one optional.
class Params
  # rubocop:disable Metrics/ParameterLists
  def under(a)
    a
  end
  # rubocop:enable Metrics/ParameterLists

  # rubocop:disable Metrics/ParameterLists
  def at_max(a, b)
    [a, b]
  end
  # rubocop:enable Metrics/ParameterLists

  # rubocop:disable Metrics/ParameterLists
  def over(a, b, c)
    [a, b, c]
  end
  # rubocop:enable Metrics/ParameterLists

  # rubocop:disable Metrics/ParameterLists
  def keywords(a, b, c:, d: 1)
    [a, b, c, d]
  end
  # rubocop:enable Metrics/ParameterLists

  # rubocop:disable Metrics/ParameterLists
  def keyword_rest(a, b, **c)
    [a, b, c]
  end
  # rubocop:enable Metrics/ParameterLists

  # rubocop:disable Metrics/ParameterLists
  def one_optional(a, b = 1)
    [a, b]
  end
  # rubocop:enable Metrics/ParameterLists

  # rubocop:disable Metrics/ParameterLists
  def two_optional(a = 1, b = 2)
    [a, b]
  end
  # rubocop:enable Metrics/ParameterLists
end
