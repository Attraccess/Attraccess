#include "render_harness.hpp"

template <typename CardScreen>
void testCard(Renderer &renderer, const std::string &name, const char *writing, const char *success)
{
    CardScreen card;
    card.setUserName(Fixtures::userName);
    if constexpr (std::is_same_v<CardScreen, EnrollmentScreen>) card.setEnrollmentTimeoutTime(Fixtures::nowMs + 30000);
    else card.setTimeoutTime(Fixtures::nowMs + 30000);
    card.init();
    ScreenGuard screen(card.getScreen(), &card);
    requireObject(screen.root, &lv_label_class, Fixtures::userName);
    auto *cancel = lv_obj_get_parent(requireObject(screen.root, &lv_label_class, "Abbrechen"));
    auto *bar = requireObject(screen.root, &lv_bar_class);
    bool canceled = false;
    card.setOnCancelCallback([&] { canceled = true; });
    lv_obj_send_event(cancel, LV_EVENT_CLICKED, nullptr);
    expect(canceled, name + ": production cancel event callback");
    const std::array<typename CardScreen::Status, 4> states = {CardScreen::STATUS_WAITING, CardScreen::STATUS_WRITING,
        CardScreen::STATUS_SUCCESS, CardScreen::STATUS_ERROR};
    const char *suffix[] = {"waiting", "writing", "success", "error"};
    const char *text[] = {"Karte an den Attractap halten", writing, success, Fixtures::errorMessage};
    const lv_color_t colors[] = {DisplayTheme::text(), DisplayTheme::warning(), DisplayTheme::success(), DisplayTheme::danger()};
    for (size_t i = 0; i < states.size(); ++i) {
        card.setStatus(states[i]);
        if (states[i] == CardScreen::STATUS_ERROR) card.setStatusMessage(FirmwareI18n::Text::literal(Fixtures::errorMessage));
        auto *status = requireObject(screen.root, &lv_label_class, text[i]);
        expectColor(lv_obj_get_style_text_color(status, LV_PART_MAIN), colors[i], name + ": status color");
        expect(lv_obj_get_style_text_font(status, LV_PART_MAIN) == &attractap_font_montserrat_latin1_32,
               name + ": server-derived status uses a Latin-1 font");
        expect(lv_obj_has_flag(cancel, LV_OBJ_FLAG_HIDDEN) == (states[i] == CardScreen::STATUS_SUCCESS), name + ": cancel visibility");
        renderer.capture(name + "-" + suffix[i]);
        FirmwareI18n::refreshTree(screen.root, "en");
        requireObject(screen.root, &lv_label_class, Fixtures::userName);
        renderer.capture(name + "-english-" + suffix[i]);
        FirmwareI18n::refreshTree(screen.root, "de");
        expect(lv_bar_get_value(bar) == 30, name + ": fixed 30-second countdown");
    }
    // Keep supplied errors literal above, and separately cover the authored
    // error identifiers used by the production application callbacks.
    card.setStatusMessage(FirmwareI18n::readerError("CARD_NOT_ACTIVE"));
    FirmwareI18n::refreshTree(screen.root, "en");
    requireObject(screen.root, &lv_label_class, "Card is inactive");
    renderer.capture(name + "-english-authored-error");
    FirmwareI18n::refreshTree(screen.root, "de");
    requireObject(screen.root, &lv_label_class, "Karte ist nicht aktiv");
    renderer.capture(name + "-german-authored-error");
    Fixtures::nowMs += 5000;
    card.loop();
    settle();
    expect(lv_bar_get_value(bar) == 25, name + ": countdown advances only with fixture clock");
    Fixtures::nowMs += 30000;
    card.loop();
    settle();
    expect(lv_bar_get_value(bar) == 0, name + ": expired countdown clamps to zero");
}

// A very long name is capped at three lines with dots and stays clear of the
// timeout bar and the chrome. Same case as the desktop layouts test.
template <typename CardScreen>
void testCardLongName(const std::string &name)
{
    constexpr char longName[] = "Maximiliane-Charlotte von Hohenzollern-Sigmaringen-Wittgenstein-Berleburg-Hohenlohe";
    CardScreen card;
    card.setUserName(longName);
    if constexpr (std::is_same_v<CardScreen, EnrollmentScreen>) card.setEnrollmentTimeoutTime(Fixtures::nowMs + 30000);
    else card.setTimeoutTime(Fixtures::nowMs + 30000);
    card.init();
    ScreenGuard screen(card.getScreen(), &card);
    lv_obj_update_layout(screen.root);

    lv_obj_t *nameLabel = nullptr;
    for (uint32_t i = 0; i < lv_obj_get_child_count(screen.root) && !nameLabel; ++i) {
        std::vector<lv_obj_t *> stack{lv_obj_get_child(screen.root, i)};
        while (!stack.empty() && !nameLabel) {
            auto *obj = stack.back();
            stack.pop_back();
            if (lv_obj_check_type(obj, &lv_label_class) &&
                lv_obj_get_style_text_font(obj, LV_PART_MAIN) == &attractap_font_montserrat_latin1_36 &&
                std::strncmp(lv_label_get_text(obj), "Maximiliane", 11) == 0)
                nameLabel = obj;
            for (uint32_t c = 0; c < lv_obj_get_child_count(obj); ++c) stack.push_back(lv_obj_get_child(obj, c));
        }
    }
    expect(nameLabel != nullptr, name + ": long name label exists");
    const auto lineHeight = lv_font_get_line_height(&attractap_font_montserrat_latin1_36);
    expect(lv_obj_get_height(nameLabel) <= 3 * lineHeight, name + ": long name capped at three lines");
    expect(lv_obj_get_height(nameLabel) > 2 * lineHeight, name + ": long name uses the three lines");
    const std::string shown = lv_label_get_text(nameLabel);
    expect(shown.size() > 3 && shown.compare(shown.size() - 3, 3, "...") == 0, name + ": capped name ends with dots");

    lv_area_t nameArea, barArea;
    lv_obj_get_coords(nameLabel, &nameArea);
    lv_obj_get_coords(requireObject(screen.root, &lv_bar_class), &barArea);
    expect(nameArea.y2 < barArea.y1 || nameArea.y1 > barArea.y2, name + ": long name does not overlap the timeout bar");
    expect(nameArea.x1 >= 0 && nameArea.x2 < Renderer::width, name + ": long name stays on screen");
    expect(nameArea.y1 > barArea.y2, name + ": long name starts below the timeout bar");
    // The network badge and footer sit in the chrome rows; the name must not reach the screen edges.
    expect(nameArea.y2 < Renderer::height - 40, name + ": long name stays above the footer");
}

void testSupervision(Renderer &renderer)
{
    SupervisionScreen supervision;
    SupervisionScreen::View view{Fixtures::nowMs + 30000, Fixtures::userName, FirmwareI18n::Text::literal(Fixtures::errorMessage), FirmwareI18n::Text::literal(Fixtures::supervisorHint)};
    supervision.render(view);
    supervision.init();
    ScreenGuard screen(supervision.getScreen(), &supervision);
    requireObject(screen.root, &lv_label_class, Fixtures::userName);
    auto *hint = requireObject(screen.root, &lv_label_class, Fixtures::supervisorHint);
    expect(lv_obj_get_style_text_font(hint, LV_PART_MAIN) == &attractap_font_montserrat_latin1_18,
           "Supervision hint uses a Latin-1 font");
    auto *cancel = lv_obj_get_parent(requireObject(screen.root, &lv_label_class, "Abbrechen"));
    const std::array<SupervisionScreen::Status, 4> states = {SupervisionScreen::STATUS_WAITING, SupervisionScreen::STATUS_VERIFYING,
        SupervisionScreen::STATUS_SUCCESS, SupervisionScreen::STATUS_ERROR};
    const char *suffix[] = {"waiting", "verifying", "success", "error"};
    const char *text[] = {"Aufsichts-Karte auflegen", "Karte gelesen...\nbitte nicht bewegen", "Freigegeben!", Fixtures::errorMessage};
    const lv_color_t colors[] = {DisplayTheme::text(), DisplayTheme::warning(), DisplayTheme::success(), DisplayTheme::danger()};
    for (size_t i = 0; i < states.size(); ++i) {
        view.status = states[i];
        supervision.render(view);
        auto *status = requireObject(screen.root, &lv_label_class, text[i]);
        expectColor(lv_obj_get_style_text_color(status, LV_PART_MAIN), colors[i], "Supervision status color");
        expect(lv_obj_get_style_text_font(status, LV_PART_MAIN) == &attractap_font_montserrat_latin1_28,
               "Supervision server-derived status uses a Latin-1 font");
        expect(lv_obj_has_flag(cancel, LV_OBJ_FLAG_HIDDEN) == (view.status == SupervisionScreen::STATUS_SUCCESS), "Supervision cancel visibility");
        renderer.capture(std::string("supervision-") + suffix[i]);
        FirmwareI18n::refreshTree(screen.root, "en");
        requireObject(screen.root, &lv_label_class, Fixtures::userName);
        renderer.capture(std::string("supervision-english-") + suffix[i]);
        FirmwareI18n::refreshTree(screen.root, "de");
    }
    view.status = SupervisionScreen::STATUS_ERROR;
    view.statusMessage = FirmwareI18n::readerError("CARD_NOT_ACTIVE");
    view.supervisorHint = FirmwareI18n::Text::format(FirmwareI18n::Message::Breadcrumb, {
        FirmwareI18n::Message::TapSupervisorCardOrApproveInTheAppWebInterface,
        FirmwareI18n::Text::literal("Maintenance %s")});
    supervision.render(view);
    FirmwareI18n::refreshTree(screen.root, "en");
    requireObject(screen.root, &lv_label_class, "Card is inactive");
    requireObject(screen.root, &lv_label_class, "Tap supervisor card or approve in the\napp/web interface\nMaintenance %s");
    renderer.capture("supervision-english-authored-hint");
    FirmwareI18n::refreshTree(screen.root, "de");
    requireObject(screen.root, &lv_label_class, "Karte ist nicht aktiv");
    renderer.capture("supervision-german-authored-hint");
    unsigned canceled = 0;
    supervision.setOnCancelCallback([&] { ++canceled; });
    supervision.armCancelGuard();
    lv_obj_send_event(cancel, LV_EVENT_PRESSED, nullptr);
    lv_obj_send_event(cancel, LV_EVENT_CLICKED, nullptr);
    expect(canceled == 0, "Supervision rejects an early cancel press");
    Fixtures::nowMs += 1001;
    lv_obj_send_event(cancel, LV_EVENT_PRESSED, nullptr);
    lv_obj_send_event(cancel, LV_EVENT_CLICKED, nullptr);
    expect(canceled == 1, "Supervision accepts a deliberate cancel press after guard");
}

void testMassIntroduction(Renderer &renderer)
{
    MassIntroductionScreen scan;
    MassIntroductionScreen::View view;
    view.deadlineMs = Fixtures::nowMs + 900000;
    view.durationMs = 900000;
    view.targetName = "Lasercutter";
    view.introducerName = Fixtures::userName;
    scan.render(view);
    scan.init();
    ScreenGuard screen(scan.getScreen(), &scan);
    requireObject(screen.root, &lv_label_class, "Sammeleinweisung");
    requireObject(screen.root, &lv_label_class, "Lasercutter");
    requireObject(screen.root, &lv_label_class, "0 eingewiesen · noch 15:00");
    requireObject(screen.root, &lv_label_class, "Karte auflegen, um eingewiesen zu werden\nEinweiser: Alex Example");
    auto *bar = requireObject(screen.root, &lv_bar_class);
    expect(lv_bar_get_max_value(bar) == 900 && lv_bar_get_value(bar) == 900, "Mass introduction bar spans the session");
    auto *cancel = lv_obj_get_parent(requireObject(screen.root, &lv_label_class, "Abbrechen"));
    const std::array<MassIntroductionScreen::Status, 5> states = {MassIntroductionScreen::STATUS_WAITING,
        MassIntroductionScreen::STATUS_VERIFYING, MassIntroductionScreen::STATUS_INTRODUCED,
        MassIntroductionScreen::STATUS_ALREADY_INTRODUCED, MassIntroductionScreen::STATUS_ERROR};
    const char *suffix[] = {"waiting", "verifying", "introduced", "already-introduced", "error"};
    const char *german[] = {"Bereit für die nächste Karte", "Karte gelesen...\nbitte nicht bewegen", "Ute Müller eingewiesen",
        "Ute Müller war bereits eingewiesen", "Karte ist nicht aktiv"};
    const char *english[] = {"Ready for the next card", "Card read...\nplease keep it still", "Ute Müller introduced",
        "Ute Müller was already introduced", "Card is inactive"};
    const lv_color_t colors[] = {DisplayTheme::text(), DisplayTheme::warning(), DisplayTheme::success(), DisplayTheme::primary(), DisplayTheme::danger()};
    view.participantName = "Ute Müller";
    view.participantCount = 3;
    view.statusMessage = FirmwareI18n::readerError("CARD_NOT_ACTIVE");
    for (size_t i = 0; i < states.size(); ++i) {
        view.status = states[i];
        scan.render(view);
        auto *status = requireObject(screen.root, &lv_label_class, german[i]);
        expectColor(lv_obj_get_style_text_color(status, LV_PART_MAIN), colors[i], "Mass introduction status color");
        expect(lv_obj_get_style_text_font(status, LV_PART_MAIN) == &attractap_font_montserrat_latin1_28,
               "Mass introduction status uses a Latin-1 font");
        expect(!lv_obj_has_flag(cancel, LV_OBJ_FLAG_HIDDEN), "Mass introduction can always be cancelled");
        requireObject(screen.root, &lv_label_class, "3 eingewiesen · noch 15:00");
        renderer.capture(std::string("mass-introduction-") + suffix[i]);
        FirmwareI18n::refreshTree(screen.root, "en");
        requireObject(screen.root, &lv_label_class, english[i]);
        requireObject(screen.root, &lv_label_class, "3 introduced · 15:00 left");
        renderer.capture(std::string("mass-introduction-english-") + suffix[i]);
        FirmwareI18n::refreshTree(screen.root, "de");
    }
    // Long German target and the longest status still leave the cancel button on the panel.
    view.targetName = "Holzwerkstatt Formatkreissäge und Abrichthobel";
    view.statusMessage = FirmwareI18n::Message::MassIntroductionNoResponse;
    scan.render(view);
    lv_obj_update_layout(screen.root);
    lv_area_t bounds;
    lv_obj_get_coords(cancel, &bounds);
    expect(bounds.y2 < 480, "Mass introduction layout fits long names and messages");
    renderer.capture("mass-introduction-long-error");
    Fixtures::nowMs += 61500;
    scan.loop();
    requireObject(screen.root, &lv_label_class, "3 eingewiesen · noch 13:59");
    expect(lv_bar_get_value(bar) == 839, "Mass introduction countdown advances with the clock");
    Fixtures::nowMs += 900000;
    scan.loop();
    requireObject(screen.root, &lv_label_class, "3 eingewiesen · noch 0:00");
    unsigned canceled = 0;
    scan.setOnCancelCallback([&] { ++canceled; });
    scan.armCancelGuard();
    lv_obj_send_event(cancel, LV_EVENT_PRESSED, nullptr);
    lv_obj_send_event(cancel, LV_EVENT_CLICKED, nullptr);
    expect(canceled == 0, "Mass introduction rejects an early cancel press");
    Fixtures::nowMs += 1001;
    lv_obj_send_event(cancel, LV_EVENT_PRESSED, nullptr);
    lv_obj_send_event(cancel, LV_EVENT_CLICKED, nullptr);
    expect(canceled == 1, "Mass introduction accepts a deliberate cancel press after guard");
}

// Started at this reader (ATT-1568): the code for phones, the changing number, and who took part.
void testMassIntroductionStartedHere(Renderer &renderer)
{
    MassIntroductionScreen scan;
    auto start = std::make_shared<ApiMassIntroduction::MassIntroductionStartCommand>();
    start->startedAtReader = true;
    start->joinUrl = "https://werkstatt.example.org/mass-introduction/3f1c2b7e-7a51-4f0e-9d1c-2f6f3a1b9c55";
    start->codes = {"482913", "207655"};
    start->codeChangesInMs = 5000;
    MassIntroductionScreen::View view;
    view.deadlineMs = Fixtures::nowMs + 900000;
    view.durationMs = 900000;
    view.receivedAtMs = Fixtures::nowMs;
    view.targetName = "Holzwerkstatt Formatkreissäge und Abrichthobel";
    view.startedHere = start;
    scan.render(view);
    scan.init();
    ScreenGuard screen(scan.getScreen(), &scan);
    requireObject(screen.root, &lv_label_class, "482 913");
    requireObject(screen.root, &lv_qrcode_class);
    auto *end = lv_obj_get_parent(requireObject(screen.root, &lv_label_class, "Beenden"));
    view.status = MassIntroductionScreen::STATUS_ALREADY_INTRODUCED;
    view.participantName = "Maximilian Alexander von Hohenstein-Waldburg";
    scan.render(view);
    lv_obj_update_layout(screen.root);
    lv_area_t bounds;
    lv_obj_get_coords(end, &bounds);
    expect(bounds.y2 <= 452, "Mass introduction by phone fits long names");
    renderer.capture("mass-introduction-here-long-names");
    Fixtures::nowMs += 5000;
    scan.loop();
    requireObject(screen.root, &lv_label_class, "207 655");
    // The last number stays: the reader has every number of the session.
    Fixtures::nowMs += 60000;
    scan.loop();
    requireObject(screen.root, &lv_label_class, "207 655");
    FirmwareI18n::refreshTree(screen.root, "en");
    renderer.capture("mass-introduction-here-english");

    MassIntroductionScreen::Summary summary;
    summary.title = FirmwareI18n::Message::MassIntroductionEnded;
    summary.targetName = view.targetName;
    for (int i = 0; i < 8; ++i) summary.names.push_back({view.participantName, i % 2 == 0});
    summary.count = 12;
    scan.showSummary(summary);
    requireObject(screen.root, &lv_label_class, "und 8 weitere");
    lv_obj_get_coords(lv_obj_get_parent(requireObject(screen.root, &lv_label_class, "Fertig")), &bounds);
    expect(bounds.y2 <= 452, "Mass introduction summary fits many long names");
    renderer.capture("mass-introduction-here-summary");

    // No address for phones: cards only, and the button still ends it.
    auto cards = std::make_shared<ApiMassIntroduction::MassIntroductionStartCommand>(*start);
    cards->joinUrl.clear();
    view.startedHere = cards;
    scan.render(view);
    requireObject(screen.root, &lv_label_class, "Beenden");
    expect(!findObject(screen.root, &lv_qrcode_class), "Without an address there is no code to scan");
}

void testPin(Renderer &renderer)
{
    PinInputPage pin;
    ScreenGuard screen(pin.init(FirmwareI18n::Message::DevicePin));
    auto *field = requireObject(screen.root, &lv_textarea_class);
    auto *keyboard = requireObject(screen.root, &lv_keyboard_class);
    auto *title = requireObject(screen.root, &lv_label_class, "Geräte-PIN");
    expect(lv_obj_get_style_text_font(title, LV_PART_MAIN) == &attractap_font_montserrat_latin1_32,
           "Device PIN title preserves its original 32px size");
    lv_font_glyph_dsc_t titleGlyph{};
    expect(lv_font_get_glyph_dsc(lv_obj_get_style_text_font(title, LV_PART_MAIN), &titleGlyph, 0xE4, 0)
               && !titleGlyph.is_placeholder,
           "Device PIN title renders its umlaut without a placeholder");
    expect(lv_keyboard_get_textarea(keyboard) == field, "Production PIN keyboard is bound to field");
    setState(field, LV_STATE_FOCUSED);
    renderer.capture("pin-empty");
    // Drive the real LVGL keyboard callback with its real key map.
    for (char digit : std::string(Fixtures::pin)) {
        uint32_t id = 0;
        while (const char *text = lv_buttonmatrix_get_button_text(keyboard, id)) {
            if (text[0] == digit && text[1] == '\0') break;
            ++id;
        }
        expect(lv_buttonmatrix_get_button_text(keyboard, id) != nullptr, "Numeric key exists");
        lv_buttonmatrix_set_selected_button(keyboard, id);
        lv_obj_send_event(keyboard, LV_EVENT_VALUE_CHANGED, nullptr);
    }
    expect(std::strcmp(lv_textarea_get_text(field), Fixtures::pin) == 0, "Real keyboard enters deterministic PIN");
    expectColor(lv_obj_get_style_text_color(title, LV_PART_MAIN), DisplayTheme::text(), "Valid PIN color");
    renderer.capture("pin-valid");
    lv_buttonmatrix_set_selected_button(keyboard, 0);
    lv_buttonmatrix_set_button_ctrl(keyboard, 1, LV_BUTTONMATRIX_CTRL_DISABLED);
    lv_buttonmatrix_set_button_ctrl(keyboard, 2, LV_BUTTONMATRIX_CTRL_CHECKED);
    setState(keyboard, LV_STATE_PRESSED);
    renderer.capture("pin-key-states");
    setState(keyboard, LV_STATE_DEFAULT);
    lv_buttonmatrix_clear_button_ctrl(keyboard, 1, LV_BUTTONMATRIX_CTRL_DISABLED);
    lv_buttonmatrix_clear_button_ctrl(keyboard, 2, LV_BUTTONMATRIX_CTRL_CHECKED);
    unsigned confirmed = 0;
    std::string confirmedPin;
    pin.setOnConfirmCallback([&](const std::string &value) {
        confirmedPin = value;
        ++confirmed;
        return false;
    });
    lv_obj_send_event(keyboard, LV_EVENT_READY, nullptr);
    expect(confirmedPin == Fixtures::pin, "Production confirm callback receives PIN");
    expect(confirmed == 1 && std::strlen(lv_textarea_get_text(field)) == 0, "PIN confirm clears field");
    expectColor(lv_obj_get_style_text_color(title, LV_PART_MAIN), DisplayTheme::danger(), "Rejected PIN color");
    renderer.capture("pin-rejected");
    lv_textarea_set_text(field, "123");
    lv_obj_send_event(keyboard, LV_EVENT_READY, nullptr);
    expect(confirmed == 1, "Short PIN cannot confirm");
    bool canceled = false;
    pin.setOnCancelCallback([&] { canceled = true; });
    lv_obj_send_event(keyboard, LV_EVENT_CANCEL, nullptr);
    expect(canceled && std::strlen(lv_textarea_get_text(field)) == 0, "PIN cancel callback clears field");
}

void testPowerOffLocales(Renderer &renderer)
{
    auto *root = lv_obj_create(nullptr);
    ScreenGuard guard(root);
    unsigned confirmed = 0;
    // The router is not part of this harness: present the confirmation the way Display does.
    ConfirmScreen confirmScreen;
    PowerOffButton::setConfirmPresenter(
        [&](ConfirmScreen::Config config) {
            confirmScreen.configure(std::move(config));
            confirmScreen.init();
            lv_screen_load(confirmScreen.getScreen());
        },
        [&] { lv_screen_load(root); });
    auto *button = PowerOffButton::create(root, [&] { ++confirmed; });
    lv_obj_send_event(button, LV_EVENT_CLICKED, nullptr);
    expect(lv_screen_active() == confirmScreen.getScreen(), "Power-off asks on a full-screen confirmation");
    FirmwareI18n::refreshTree(confirmScreen.getScreen(), "en");
    requireObject(confirmScreen.getScreen(), &lv_label_class, "Power off");
    renderer.capture("power-off-english");
    FirmwareI18n::refreshTree(confirmScreen.getScreen(), "de");
    requireObject(confirmScreen.getScreen(), &lv_label_class, "Ausschalten");
    renderer.capture("power-off-german");
    auto *cancel = lv_obj_get_parent(requireObject(confirmScreen.getScreen(), &lv_label_class, "Abbrechen"));
    lv_obj_send_event(cancel, LV_EVENT_CLICKED, nullptr);
    // Cancel is the router's business (Display); here only the callback must not fire.
    expect(confirmed == 0, "Cancel does not power off");
    lv_screen_load(root);
    lv_obj_send_event(button, LV_EVENT_CLICKED, nullptr);
    auto *confirm = lv_obj_get_parent(requireObject(confirmScreen.getScreen(), &lv_label_class, "Ausschalten"));
    lv_obj_send_event(confirm, LV_EVENT_CLICKED, nullptr);
    expect(confirmed == 1 && lv_screen_active() == root, "Production confirm callback fires once and hands the screen back");
    confirmScreen.destroy();
}

void testFormAndProjectLocaleRefresh(Renderer &renderer)
{
    {
    ProjectSelectScreen picker;
    API::ProjectsOfUserResponse projects{};
    projects.page = 2; projects.limit = 10; projects.total = 50; projects.count = 1;
    projects.items[0] = {42, "Maintenance %s"};
    picker.setProjects(projects);
    picker.begin();
    ScreenGuard pickerGuard(picker.getScreen(), &picker);
    requireObject(pickerGuard.root, &lv_label_class, "Seite 2 von 5");
    FirmwareI18n::refreshTree(pickerGuard.root, "en");
    requireObject(pickerGuard.root, &lv_label_class, "Page 2 of 5");
    requireObject(pickerGuard.root, &lv_label_class, "Maintenance %s");
    renderer.capture("projects-english-page-two");
    FirmwareI18n::refreshTree(pickerGuard.root, "de");
    requireObject(pickerGuard.root, &lv_label_class, "Seite 2 von 5");
    renderer.capture("projects-german-page-two");
    } // The picker's guard goes before the forms' own: it restores the screen it found.

    FormsScreen forms;
    API::ResourceUsageFormRequest request{};
    request.resourceId = 1; request.action = API::ResourceUsageFormActionType::START;
    request.resourceName = "Maintenance"; request.formCount = 1;
    request.forms[0] = {1, "Notes %s", 1};
    forms.showForm(request);
    API::ResourceUsageFormFieldsPage page{};
    page.formId = 1; page.fieldCount = 1;
    page.fields[0].id = 5; page.fields[0].name = "Maintenance";
    page.fields[0].type = API::ResourceUsageFormFieldType::TEXT;
    page.fields[0].isRequired = true;
    page.fields[0].options.text.hasPlaceholder = true;
    page.fields[0].options.text.placeholder = "Maintenance";
    forms.renderFormField(page, false, true, 2, 3);
    ScreenGuard guard(forms.getScreen(), &forms);
    const auto click = [](lv_obj_t *root, const char *caption) {
        lv_obj_send_event(lv_obj_get_parent(requireObject(root, &lv_label_class, caption)), LV_EVENT_CLICKED, nullptr);
    };
    click(guard.root, "Absenden");
    requireObject(guard.root, &lv_label_class, "Pflichtfeld");
    FirmwareI18n::refreshTree(guard.root, "en");
    requireObject(guard.root, &lv_label_class, "Required field");
    requireObject(guard.root, &lv_label_class, "Please complete before starting");
    requireObject(guard.root, &lv_label_class, "Maintenance \xE2\x80\x93 Notes %s");
    renderer.capture("form-english-validation");
    API::ResourceUsageFormPageResult result{};
    result.formId = 1; result.errorCount = 1;
    result.errors[0].fieldId = 5; result.errors[0].code = "INVALID_NUMBER";
    result.errors[0].message = "Raw diagnostic %s";
    forms.showFormPageErrors(result);
    FirmwareI18n::refreshTree(guard.root, "en");
    requireObject(guard.root, &lv_label_class, "Please enter a valid number");
    renderer.capture("form-server-error-english");
    FirmwareI18n::refreshTree(guard.root, "de");
    requireObject(guard.root, &lv_label_class, "Bitte eine gültige Zahl eingeben");
    renderer.capture("form-server-error-german");
    // The limits of a number, in both languages, as in the web app. Older servers send none: the text above stays.
    struct { const char *min, *max, *german, *english; } limits[] = {
        {"1", "10", "Bitte eine Zahl von 1 bis 10 eingeben", "Enter a number from 1 to 10"},
        {"-2.5", "", "Bitte eine Zahl ab -2.5 eingeben", "Enter a number of at least -2.5"},
        {"", "0", "Bitte eine Zahl bis 0 eingeben", "Enter a number of at most 0"},
        {"-100000000000000000000000000000000000", "100000000000000000000000000000000000",
         "Bitte eine Zahl von -100000000000000000000000000000000000 bis 100000000000000000000000000000000000 eingeben",
         "Enter a number from -100000000000000000000000000000000000 to 100000000000000000000000000000000000"},
    };
    for (const auto &limit : limits) {
        result.errors[0].min = limit.min; result.errors[0].max = limit.max;
        forms.showFormPageErrors(result);
        for (const bool german : {true, false}) {
            FirmwareI18n::refreshTree(guard.root, german ? "de" : "en");
            auto *shown = requireObject(guard.root, &lv_label_class, german ? limit.german : limit.english);
            lv_obj_update_layout(guard.root);
            lv_area_t area; lv_obj_get_coords(shown, &area);
            lv_point_t text; lv_text_get_size(&text, lv_label_get_text(shown), lv_obj_get_style_text_font(shown, LV_PART_MAIN), 0, 0,
                                              lv_obj_get_content_width(shown), LV_TEXT_FLAG_NONE);
            expect(area.x1 >= 0 && area.x2 < 480 && lv_obj_is_visible(shown) && text.x <= lv_obj_get_width(shown) &&
                       text.y <= lv_obj_get_height(shown),
                   "The limits of a number stay on the screen");
        }
    }
    renderer.capture("form-number-limits-long");
    result.errors[0].min.clear(); result.errors[0].max.clear();
    result.errors[0].code = "UNKNOWN_FIELD";
    forms.showFormPageErrors(result);
    FirmwareI18n::refreshTree(guard.root, "de");
    auto *unknownFieldError = requireObject(guard.root, &lv_label_class, "Eingabe ungültig.");
    renderer.capture("form-unknown-field-german");
    FirmwareI18n::refreshTree(guard.root, "en");
    expect(requireObject(guard.root, &lv_label_class, "Invalid input.") == unknownFieldError,
           "Known form error binding survives language refresh");
    renderer.capture("form-unknown-field-english");
    for (const auto *code : {"FUTURE_ERROR", ""}) {
        result.errors[0].code = code;
        forms.showFormPageErrors(result);
        for (const auto *locale : {"de", "en"}) {
            FirmwareI18n::refreshTree(guard.root, locale);
            requireObject(guard.root, &lv_label_class, "Invalid input.");
        }
    }
    result.errors[0].fieldId = 999; // Not on the displayed page.
    for (const auto *code : {"FUTURE_ERROR", ""}) {
        result.errors[0].code = code;
        forms.showFormPageErrors(result);
        for (const auto *locale : {"de", "en"}) {
            FirmwareI18n::refreshTree(guard.root, locale);
            requireObject(guard.root, &lv_label_class, "Invalid input.");
            expect(findObject(guard.root, &lv_label_class, "Raw diagnostic %s") == nullptr, "Unmatched errors do not leak diagnostics");
        }
    }
    FirmwareI18n::refreshTree(guard.root, "de");
    renderer.capture("form-unmatched-error-english-fallback");
    click(guard.root, "Maintenance");
    const std::function<lv_obj_t *(lv_obj_t *)> visibleKeyboard = [&](lv_obj_t *object) -> lv_obj_t * {
        if (lv_obj_check_type(object, &lv_keyboard_class)) {
            bool shown = true; // Layout may not have run yet, so look at the flags rather than the area.
            for (auto *node = object; node; node = lv_obj_get_parent(node)) shown = shown && !lv_obj_has_flag(node, LV_OBJ_FLAG_HIDDEN);
            if (shown) return object;
        }
        for (uint32_t i = 0; i < lv_obj_get_child_count(object); ++i)
            if (auto *found = visibleKeyboard(lv_obj_get_child(object, i))) return found;
        return nullptr;
    };
    auto *keyboard = visibleKeyboard(guard.root);
    expect(keyboard != nullptr, "Open form editor shows its keyboard");
    auto *field = lv_keyboard_get_textarea(keyboard);
    expect(field != nullptr, "Production editor connects its textarea");
    expect(std::string(lv_textarea_get_placeholder_text(field)) == "Maintenance", "Server placeholder has literal ownership");
    lv_textarea_set_text(field, "value %s\nMaintenance");
    FirmwareI18n::refreshTree(guard.root, "de");
    expect(std::string(lv_textarea_get_text(field)) == "value %s\nMaintenance", "Editor value survives locale change");
    renderer.capture("form-german-editor");
    lv_obj_send_event(keyboard, LV_EVENT_READY, nullptr);
    FirmwareI18n::refreshTree(guard.root, "en");
    requireObject(guard.root, &lv_label_class, "value %s\nMaintenance");
    renderer.capture("form-english-entered-preview");
    FirmwareI18n::refreshTree(guard.root, "de");
    requireObject(guard.root, &lv_label_class, "value %s\nMaintenance");
    renderer.capture("form-german-entered-preview");
    forms.resetForm();
}

void testFirmwareUpdateLocales(Renderer &renderer)
{
    FirmwareUpdateScreen screen;
    screen.setAvailableVersion("2.0.0");
    screen.setProgress(67);
    screen.init();
    ScreenGuard guard(screen.getScreen(), &screen);
    auto *title = requireObject(guard.root, &lv_label_class, "Softwareaktualisierung");
    auto *version = requireObject(guard.root, &lv_label_class, "test -> 2.0.0");
    FirmwareI18n::refreshTree(guard.root, "en");
    expect(std::string(lv_label_get_text(title)) == "Software update",
           "Production firmware update title translates to English");
    expect(std::string(lv_label_get_text(version)) == "test -> 2.0.0",
           "Firmware version supplied by the updater remains unchanged");
    FirmwareI18n::refreshTree(guard.root, "de");
    expect(std::string(lv_label_get_text(version)) == "test -> 2.0.0",
           "Version data is preserved across locale refresh");
    FirmwareI18n::refreshTree(guard.root, "en");
    renderer.capture("firmware-update-english");
    FirmwareI18n::refreshTree(guard.root, "de");
    expect(std::string(lv_label_get_text(title)) == "Softwareaktualisierung",
           "Production firmware update title refreshes to German");
    renderer.capture("firmware-update-german");

    screen.showFailed();
    screen.setProgress(68);
    screen.setAvailableVersion("2.0.0");
    expect(std::string(lv_label_get_text(title)) == "Aktualisierung fehlgeschlagen",
           "An aborted update stays visible while progress is still reported");
    expect(std::string(lv_label_get_text(version)) == "Der Attractap wird jetzt neu gestartet.",
           "An aborted update announces the restart");
    renderer.capture("firmware-update-failed-german");
    FirmwareI18n::refreshTree(guard.root, "en");
    expect(std::string(lv_label_get_text(title)) == "Update failed", "The aborted update translates to English");
    renderer.capture("firmware-update-failed-english");
}

template void testCard<EnrollmentScreen>(Renderer &, const std::string &, const char *, const char *);
template void testCard<ResetScreen>(Renderer &, const std::string &, const char *, const char *);
template void testCardLongName<EnrollmentScreen>(const std::string &);
template void testCardLongName<ResetScreen>(const std::string &);
