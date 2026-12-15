# frozen_string_literal: true

# Metrics/AbcSize at Max 3, with repeated attributes counted once.
class Abc
  # rubocop:disable Metrics/AbcSize
  def under
    one
    two
  end
  # rubocop:enable Metrics/AbcSize

  # rubocop:disable Metrics/AbcSize
  def at_max
    one
    two
    three
  end
  # rubocop:enable Metrics/AbcSize

  # rubocop:disable Metrics/AbcSize
  def over
    x = one
    two(x)
    three
  end
  # rubocop:enable Metrics/AbcSize

  # rubocop:disable Metrics/AbcSize
  def repeated
    foo.bar
    foo.bar
    foo.bar
    foo.bar
  end
  # rubocop:enable Metrics/AbcSize

  # rubocop:disable Metrics/AbcSize
  def reassigned(obj)
    obj.a
    obj.b
    obj = 2
    obj.a
    obj.b
  end
  # rubocop:enable Metrics/AbcSize

  # rubocop:disable Metrics/AbcSize
  def setter
    foo
    self.foo = 1
    foo
  end
  # rubocop:enable Metrics/AbcSize

  # rubocop:disable Metrics/AbcSize
  def shorthand
    foo.bar
    foo.bar ||= 1
    foo.bar
  end
  # rubocop:enable Metrics/AbcSize

  # rubocop:disable Metrics/AbcSize
  def allowed_abc
    x = one
    y = two(x)
    three(x, y)
  end
  # rubocop:enable Metrics/AbcSize

  # rubocop:disable Metrics/AbcSize
  def pattern_heavy
    x = one
    y = two(x)
    three(x, y)
  end
  # rubocop:enable Metrics/AbcSize

  # rubocop:disable Metrics/AbcSize
  define_method(:pattern_block) do
    x = one
    y = two(x)
    three(x, y)
  end
  # rubocop:enable Metrics/AbcSize

  # rubocop:disable Metrics/AbcSize
  def not_pattern_heavy
    x = one
    y = two(x)
    three(x, y)
  end
  # rubocop:enable Metrics/AbcSize
end
