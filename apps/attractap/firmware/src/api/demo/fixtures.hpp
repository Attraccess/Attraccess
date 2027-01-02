#pragma once
#include <string>
#include <ctime>

// ---------------------------------------------------------------------------
// Demo fixtures: fake projects + the CNC start form
// ---------------------------------------------------------------------------

namespace
{
    // A handful of fake projects to pick from in the project selector.
    constexpr uint32_t DEMO_PROJECT_COUNT = 6;
    constexpr uint32_t DEMO_PROJECT_PAGE_SIZE = 4;

    // Start form shown when a session on the CNC (resource id 1) begins.
    constexpr uint32_t CNC_RESOURCE_ID = 1;
    constexpr uint32_t CNC_FORM_ID = 10;

    // The machine of another reader on which every demo card holder has a session running (ATT-1569).
    constexpr uint32_t ELSEWHERE_RESOURCE_ID = 900;

    struct CncField
    {
        uint32_t id;
        const char *name;
        const char *description;
        const char *type; // text | number | boolean | select | image
        bool required;
    };
    const CncField CNC_FIELDS_DE[] = {
        {101, "Material", "Werkstoff des Werkstücks", "select", true},
        {102, "Auftragsnummer", "Interne Auftrags-ID", "text", true},
        {103, "Geschätzte Laufzeit (Min)", "Optional", "number", false},
        {104, "Absaugung geprüft", "Späneabsaugung aktiv?", "boolean", true},
        {105, "Foto des Werkstücks", "Optional, mit dem Handy", "image", false},
    };
    const CncField CNC_FIELDS_EN[] = {
        {101, "Material", "Workpiece material", "select", true},
        {102, "Job number", "Internal job ID", "text", true},
        {103, "Estimated runtime (min)", "Estimated runtime", "number", false},
        {104, "Extraction checked", "Is chip extraction active?", "boolean", true},
        {105, "Photo of the workpiece", "Optional, with your phone", "image", false},
    };
    // The demo image field: a made-up photo link and a count that grows as if the phone uploaded.
    constexpr uint32_t CNC_IMAGE_MAX = 3;
    constexpr const char *CNC_IMAGE_URL = "https://demo.attraccess.invalid/form-photo/DemoToken0123456789abc";
    // The limits of the number field.
    constexpr int CNC_NUMBER_MIN = 1;
    constexpr int CNC_NUMBER_MAX = 480;
    constexpr uint32_t CNC_FIELD_COUNT = sizeof(CNC_FIELDS_DE) / sizeof(CNC_FIELDS_DE[0]);
    // Stable submitted values. The demo-only display mapping in
    // display/demoFormOptions.hpp gives them bilingual, refreshable captions.
    const char *const CNC_MATERIALS[] = {"Aluminium", "Holz", "Kunststoff", "Messing", "Stahl"};

    std::string toIso8601(time_t t)
    {
        struct tm tmv;
        gmtime_r(&t, &tmv);
        char buf[24];
        strftime(buf, sizeof(buf), "%Y-%m-%dT%H:%M:%S", &tmv);
        return std::string(buf);
    }
} // namespace
