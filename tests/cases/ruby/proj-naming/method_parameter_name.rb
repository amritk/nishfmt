# frozen_string_literal: true

# Parameter names under a shorter minimum.
class Params
  def two(ab) # rubocop:disable Naming/MethodParameterName
    ab
  end

  def one(q) # rubocop:disable Naming/MethodParameterName
    q
  end

  def allowed(x) # rubocop:disable Naming/MethodParameterName
    x
  end

  def numbered(item2) # rubocop:disable Naming/MethodParameterName
    item2
  end

  def forbidden(data) # rubocop:disable Naming/MethodParameterName
    data
  end

  def underscored(_data) # rubocop:disable Naming/MethodParameterName
    nil
  end

  def plain(name) # rubocop:disable Naming/MethodParameterName
    name
  end
end
