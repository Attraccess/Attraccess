#include "connectionProblemScreen.hpp"

#include "../../../state/state.hpp"
#include "../../fonts/attractap_fonts.hpp"
#include "../../shared/labelFit.hpp"
#include "../../shared/qrCard.hpp"
#include "../../shared/resultLayout.hpp"
#include "../../shared/screenChrome.hpp"

namespace
{
    using connection_help::Cause;
    using FirmwareI18n::Message;
    using FirmwareI18n::Text;

    constexpr int32_t RowGap = 8;
    constexpr int32_t ButtonHeight = 48;
    constexpr int32_t QrSize = 180;
    constexpr int32_t HintGap = 14;
    constexpr int32_t HintWidth = ScreenChrome::ContentWidth - QrSize - HintGap;
    constexpr int32_t HalfWidth = (ScreenChrome::ContentWidth - RowGap) / 2;

    Message titleOf(Cause cause)
    {
        switch (cause)
        {
        case Cause::Address: return Message::HelpAddressTitle;
        case Cause::Unreachable: return Message::HelpUnreachableTitle;
        case Cause::ProxyWebsocket: return Message::HelpProxyTitle;
        case Cause::ServerDown: return Message::HelpServerDownTitle;
        case Cause::SslMismatch: return Message::HelpSslTitle;
        case Cause::Certificate: return Message::HelpCertificateTitle;
        case Cause::ServerUntrusted: return Message::HelpUntrustedTitle;
        case Cause::SessionFailed: return Message::HelpSessionTitle;
        case Cause::ReaderModule: return Message::HelpModuleTitle;
        case Cause::Network:
        case Cause::None: break;
        }
        return Message::HelpNetworkTitle;
    }

    Text hintOf(const ConnectionProblemScreen::Content &content)
    {
        switch (content.cause)
        {
        case Cause::Address: return Message::HelpAddress;
        case Cause::Unreachable: return Message::HelpUnreachable;
        case Cause::ProxyWebsocket: return Message::HelpProxy;
        case Cause::ServerDown: return Message::HelpServerDown;
        case Cause::SslMismatch: return Message::HelpSsl;
        case Cause::Certificate: return Message::HelpCertificate;
        case Cause::ServerUntrusted: return Message::HelpUntrusted;
        case Cause::SessionFailed: return Message::HelpSession;
        case Cause::ReaderModule: return Message::HelpModule;
        case Cause::Network:
        case Cause::None: break;
        }
        if (content.wifi.empty()) return Message::HelpNetworkNoWifi;
        return Text::format(Message::HelpNetworkWifi, {Text::literal(content.wifi) /* i18n-data: Name of the configured Wi-Fi; preserve exact contents. */});
    }

    // The address without "https://" and the section: short enough to read and type.
    std::string readableLink(const std::string &url)
    {
        const size_t start = url.find("//") + 2;
        return url.substr(start, url.find('#') - start);
    }

    lv_obj_t *createRow(lv_obj_t *parent, int32_t gap)
    {
        lv_obj_t *row = ResultLayout::createButtonRow(parent);
        lv_obj_set_style_pad_column(row, gap, 0);
        lv_obj_set_flex_align(row, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
        return row;
    }
}

void ConnectionProblemScreen::show(const Content &next)
{
    if (next == content) return;
    const Content before = content;
    content = next;
    if (!screen) return;
    if (next.cause != before.cause || next.server != before.server || next.useSSL != before.useSSL || next.wifi != before.wifi)
    {
        build();
        return;
    }
    refreshRetry();
    refreshBluetooth();
}

void ConnectionProblemScreen::init()
{
    if (screen) return;
    screen = ScreenChrome::createScreen();
    lv_obj_set_flex_flow(screen, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_flex_align(screen, LV_FLEX_ALIGN_SPACE_BETWEEN, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    lv_obj_set_style_pad_row(screen, 4, LV_PART_MAIN);
    build();
}

void ConnectionProblemScreen::build()
{
    bluetoothError.clear();
    bluetoothStatus.forget();
    lv_obj_clean(screen);
    language = State::getActiveLanguage();

    lv_obj_t *title = lv_label_create(screen);
    lv_obj_set_style_text_color(title, DisplayTheme::warning(), 0);
    lv_obj_set_style_text_align(title, LV_TEXT_ALIGN_CENTER, 0);
    LabelFit::set(title, titleOf(content.cause), {&attractap_font_montserrat_latin1_28, &attractap_font_montserrat_latin1_24,
                                                  &attractap_font_montserrat_latin1_20}, ScreenChrome::ContentWidth);

    if (!content.server.empty())
    {
        lv_obj_t *server = lv_label_create(screen);
        lv_obj_set_style_text_color(server, DisplayTheme::muted(), 0);
        lv_obj_set_style_text_align(server, LV_TEXT_ALIGN_CENTER, 0);
        const size_t colon = content.server.rfind(':');
        LabelFit::set(server, Text::format(content.useSSL ? Message::ServerSsl : Message::ServerNoSsl,
                                           {Text::literal(content.server.substr(0, colon)) /* i18n-data: Configured server name; preserve exact contents. */,
                                            Text::literal(content.server.substr(colon + 1)) /* i18n-data: Configured port number. */}),
                      {&attractap_font_montserrat_latin1_18, &attractap_font_montserrat_latin1_16, &attractap_font_montserrat_latin1_14},
                      ScreenChrome::ContentWidth);
    }

    const std::string url = connection_help::helpUrl(content.cause, language);
    lv_obj_t *middle = createRow(screen, HintGap);
    lv_obj_t *hint = lv_label_create(middle);
    lv_obj_set_style_text_color(hint, DisplayTheme::text(), 0);
    LabelFit::set(hint, hintOf(content), {&attractap_font_montserrat_latin1_18, &attractap_font_montserrat_latin1_16}, HintWidth,
                  QrSize / lv_font_get_line_height(&attractap_font_montserrat_latin1_18));
    QrCard::create(middle, url, QrSize);

    lv_obj_t *link = lv_label_create(screen);
    lv_obj_set_style_text_color(link, DisplayTheme::muted(), 0);
    lv_obj_set_style_text_align(link, LV_TEXT_ALIGN_CENTER, 0);
    LabelFit::set(link, Text::literal(readableLink(url)) /* i18n-data: Web address of the documentation page. */,
                  {&attractap_font_montserrat_latin1_16, &attractap_font_montserrat_latin1_14}, ScreenChrome::ContentWidth);
    buildButtons();
}

void ConnectionProblemScreen::buildButtons()
{
    // Copies of the callbacks run: they may leave this screen.
    lv_obj_t *row = createRow(screen, RowGap);
    retryButton = ResultLayout::createButton(row, Message::TryAgain, DisplayTheme::primary(), false, [](lv_event_t *e) {
        if (const auto callback = static_cast<ConnectionProblemScreen *>(lv_event_get_user_data(e))->onRetry) callback();
    }, this, HalfWidth);
    retryLabel = lv_obj_get_child(retryButton, 0);
    lv_obj_t *settings = ResultLayout::createButton(row, Message::Settings, DisplayTheme::primary(), true, [](lv_event_t *e) {
        if (const auto callback = static_cast<ConnectionProblemScreen *>(lv_event_get_user_data(e))->onOpenSettings) callback();
    }, this, HalfWidth);
    bluetoothButton = ResultLayout::createButton(screen, Message::HelpOverBluetooth, DisplayTheme::primary(), true, [](lv_event_t *e) {
        if (const auto callback = static_cast<ConnectionProblemScreen *>(lv_event_get_user_data(e))->onBluetoothHelp) callback();
    }, this, ScreenChrome::ContentWidth);
    for (lv_obj_t *button : {retryButton, settings, bluetoothButton}) lv_obj_set_height(button, ButtonHeight);
    // Takes the button's place while the Bluetooth window is open.
    bluetoothStatus.create(screen, Message::HelpBluetoothOpen);
    refreshRetry();
    refreshBluetooth();
}

void ConnectionProblemScreen::refreshRetry()
{
    FirmwareI18n::setLabel(retryLabel, content.retrying ? Message::HelpTrying : Message::TryAgain);
    lv_obj_set_state(retryButton, LV_STATE_DISABLED, content.retrying);
}

void ConnectionProblemScreen::refreshBluetooth()
{
    bluetoothStatus.update();
    const bool offer = content.offerBluetooth || bluetoothError.target() == bluetoothButton;
    lv_obj_set_flag(bluetoothButton, LV_OBJ_FLAG_HIDDEN, !offer);
}

void ConnectionProblemScreen::showBluetoothError()
{
    if (screen && lv_screen_active() == screen) bluetoothError.show(bluetoothButton, Message::BluetoothSetupUnavailable);
}

void ConnectionProblemScreen::loop()
{
    if (!screen) return;
    if (language != State::getActiveLanguage()) build();
    else refreshBluetooth();
}

void ConnectionProblemScreen::destroy()
{
    bluetoothError.clear();
    bluetoothStatus.forget();
    if (screen) lv_obj_delete(screen);
    screen = retryButton = retryLabel = bluetoothButton = nullptr;
}
