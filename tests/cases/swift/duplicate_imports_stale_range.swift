@_exported import Exported

@_exported import Exported

@_exported import Exported
@_spi(X) import Exported
public func client() {
}
public func client() {
}
@_spi(X) import Exporter // expected-warning {{'@_spi' import of 'Exporter' will not include any SPI symbols}}
public func client() {
}
