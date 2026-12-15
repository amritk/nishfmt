# rubocop:disable Naming/FileName
# frozen_string_literal: true

# The default allowed names are replaced.
class Params
  def short(io) # rubocop:disable Naming/MethodParameterName
    io
  end

  def allowed(x) # rubocop:disable Naming/MethodParameterName
    x
  end
end
# rubocop:enable Naming/FileName
