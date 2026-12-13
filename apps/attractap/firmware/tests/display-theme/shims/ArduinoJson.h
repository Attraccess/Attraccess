#pragma once
// Only declarations for API's header; no JSON operations are used by screens.
#include <cstddef>
struct JsonObject {};
struct JsonObjectConst;
struct JsonVariantConst;
namespace ArduinoJson {
struct Allocator {
    virtual void *allocate(size_t size) = 0;
    virtual void deallocate(void *memory) = 0;
    virtual void *reallocate(void *memory, size_t size) = 0;
    virtual ~Allocator() = default;
};
}
struct JsonDocument {
    JsonDocument() = default;
    JsonDocument(ArduinoJson::Allocator *) {}
};
template <size_t Capacity> struct StaticJsonDocument {};
