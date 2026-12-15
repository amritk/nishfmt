# frozen_string_literal: true

# Metrics/PerceivedComplexity at Max 3.
class Perceived
  # rubocop:disable Metrics/PerceivedComplexity
  def under(a)
    one while a
  end
  # rubocop:enable Metrics/PerceivedComplexity

  # rubocop:disable Metrics/PerceivedComplexity
  def at_max(a)
    if a
      one
    else
      two
    end
  end
  # rubocop:enable Metrics/PerceivedComplexity

  # rubocop:disable Metrics/PerceivedComplexity
  def over(a, b)
    if a
      one
    else
      two
    end
    three while b
  end
  # rubocop:enable Metrics/PerceivedComplexity

  # rubocop:disable Metrics/PerceivedComplexity
  def allowed_perceived(a, b)
    if a
      one
    else
      two
    end
    three while b
  end
  # rubocop:enable Metrics/PerceivedComplexity

  # rubocop:disable Metrics/PerceivedComplexity
  def perc_ok_too(a, b)
    if a
      one
    else
      two
    end
    three while b
  end
  # rubocop:enable Metrics/PerceivedComplexity

  # rubocop:disable Metrics/PerceivedComplexity
  def not_perc_ok(a, b)
    if a
      one
    else
      two
    end
    three while b
  end
  # rubocop:enable Metrics/PerceivedComplexity
end
