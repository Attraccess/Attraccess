#include "display/i18n.hpp"
#include "connectionConfigurationScreen.hpp"
#include "../../shared/screenChrome.hpp"
#include "../../theme.hpp"
#include "../../fonts/attractap_fonts.hpp"
#include <string>

// Screen construction (tabs/widgets) and lifecycle. Behaviour-specific logic
// lives in sibling translation units:
//   _wifi.cpp      WiFi scan + network dropdown
//   _keyboard.cpp  on-screen keyboard + text-area focus
//   _save.cpp      save widgets, validation, save flow
//   _pinlock.cpp   PIN-lock overlay + callbacks

void ConnectionConfigurationScreen::init()
{
   if (this->screen)
   {
      return;
   }

   NetworkConfig networkConfig = Settings::getNetworkConfig();
   AttraccessApiConfig apiConfig = Settings::getAttraccessApiConfig();
   DeviceConfig deviceConfig = Settings::getDeviceConfig();

   this->screen = lv_obj_create(NULL);
   DisplayTheme::applyScreen(this->screen);
   // The tab bar starts below the drawer grabber and the network badge on the top layer.
   lv_obj_set_style_pad_top(this->screen, ScreenChrome::Top, LV_PART_MAIN);
   lv_obj_remove_flag(this->screen, LV_OBJ_FLAG_SCROLLABLE);
   // The tab view takes the height the keyboard leaves. A wrapping column would move a keyboard that does not fit
   // into a second column, off the display (ATT-2020).
   lv_obj_set_flex_flow(this->screen, LV_FLEX_FLOW_COLUMN);
   lv_obj_set_flex_align(this->screen, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START);

   this->tabs = lv_tabview_create(this->screen);
   lv_tabview_set_tab_bar_size(this->tabs, 50);
   lv_obj_set_width(this->tabs, lv_pct(100));
   lv_obj_set_flex_grow(this->tabs, 1);
   lv_obj_set_align(this->tabs, LV_ALIGN_CENTER);
   lv_obj_remove_flag(this->tabs, LV_OBJ_FLAG_SCROLLABLE);
   // LV_EVENT_VALUE_CHANGED of the tab view reports swipes only, not taps on a tab button.
   lv_obj_add_event_cb(lv_tabview_get_content(this->tabs), &ConnectionConfigurationScreen::onTabScrollEnd, LV_EVENT_SCROLL_END, this);
   DisplayTheme::applyScreen(this->tabs);

   this->createWifiTab(networkConfig);

   this->createApiTab(apiConfig);

   this->createDeviceTab(deviceConfig);

   this->pinLockOverlay = this->pinInputPage.init(FirmwareI18n::Message::UnlockWithPin, this->screen);
   lv_obj_add_flag(this->pinLockOverlay, LV_OBJ_FLAG_IGNORE_LAYOUT);
   lv_obj_set_style_arc_width(this->pinLockOverlay, lv_pct(100), LV_PART_MAIN | LV_STATE_DEFAULT);
   lv_obj_set_style_height(this->pinLockOverlay, lv_pct(100), LV_PART_MAIN | LV_STATE_DEFAULT);
   lv_obj_set_align(this->pinLockOverlay, LV_ALIGN_CENTER);
   lv_obj_set_width(this->pinLockOverlay, lv_pct(100));
   lv_obj_set_height(this->pinLockOverlay, lv_pct(100));
   lv_obj_set_x(this->pinLockOverlay, 0);
   lv_obj_set_y(this->pinLockOverlay, 0);

   if (!this->pinLockEnabled)
   {
      lv_obj_add_flag(this->pinLockOverlay, LV_OBJ_FLAG_HIDDEN);
   }
}

lv_obj_t *ConnectionConfigurationScreen::getScreen()
{
   return this->screen;
}

std::string ConnectionConfigurationScreen::getName()
{
   return "ConnectionConfigurationScreen";
}

void ConnectionConfigurationScreen::onScreenLeave()
{
}

void ConnectionConfigurationScreen::destroy()
{
   if (!this->screen)
   {
      return;
   }
   lv_obj_del(this->screen);
   this->screen = nullptr;
   this->pinLockOverlay = nullptr;
   this->tabs = nullptr;
   this->keyboard = nullptr;
   this->wifiSSID = nullptr;
   this->wifiPassword = nullptr;
   this->wifiSelectNetwork = nullptr;
   this->serverHostname = nullptr;
   this->labelForWifiSSID = nullptr;
   this->labelForWifiPassword = nullptr;
   this->labelForServerHostname = nullptr;
   this->useSSLSwitch = nullptr;
   this->labelForUseSSLSwitch = nullptr;
   this->resetCertButton = nullptr;
   this->resetCertLabel = nullptr;
   this->devicePin = nullptr;
   this->labelForDevicePin = nullptr;
   this->beeperEnabled = nullptr;
   this->wifiScanRequested = false;
   this->wifiScanCompleted = false;
   this->wifiDropdownHasNetworks = false;
   this->wifiScanStartMs = 0;
   for (BtSetupStatus &status : this->bluetoothSetupStatus)
      status.forget();
   this->bluetoothSetupStatusCount = 0;
}

void ConnectionConfigurationScreen::createApiTab(const AttraccessApiConfig &apiConfig)
{

   lv_obj_t *apiTab = FirmwareI18n::addTab(this->tabs, FirmwareI18n::Message::Api);
   lv_obj_set_flex_flow(apiTab, LV_FLEX_FLOW_COLUMN);
   lv_obj_set_flex_align(apiTab, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START);

   this->labelForServerHostname = lv_label_create(apiTab);
   lv_obj_set_width(this->labelForServerHostname, LV_SIZE_CONTENT);
   lv_obj_set_height(this->labelForServerHostname, LV_SIZE_CONTENT);
   lv_obj_set_align(this->labelForServerHostname, LV_ALIGN_CENTER);
   FirmwareI18n::setLabel(this->labelForServerHostname, FirmwareI18n::Message::AttraccessApiUrl);
   lv_obj_set_style_text_color(this->labelForServerHostname, DisplayTheme::text(), LV_PART_MAIN | LV_STATE_DEFAULT);
   this->labelForServerHostnameDefaultColor = lv_obj_get_style_text_color(this->labelForServerHostname, LV_PART_MAIN | LV_STATE_DEFAULT);


   this->serverHostname = lv_textarea_create(apiTab);
   DisplayTheme::field(this->serverHostname);
   lv_obj_set_width(this->serverHostname, lv_pct(100));
   lv_obj_set_height(this->serverHostname, LV_SIZE_CONTENT);
   lv_obj_set_align(this->serverHostname, LV_ALIGN_CENTER);
   FirmwareI18n::setPlaceholder(this->serverHostname, FirmwareI18n::Message::EGYourDomainComOr19216811003000);
   lv_textarea_set_one_line(this->serverHostname, true);
   lv_obj_add_event_cb(this->serverHostname, &ConnectionConfigurationScreen::onTextAreaEvent, LV_EVENT_ALL, this);


   std::string fullHostname = apiConfig.hostname;
   if (apiConfig.port != 0)
   {
      fullHostname += ":" + std::to_string(apiConfig.port);
   }
   lv_textarea_set_text(this->serverHostname, fullHostname.c_str());

   lv_obj_t *useSSLContainer = lv_obj_create(apiTab);
   lv_obj_remove_style_all(useSSLContainer);
   lv_obj_set_width(useSSLContainer, lv_pct(100));
   lv_obj_set_height(useSSLContainer, LV_SIZE_CONTENT);
   lv_obj_set_align(useSSLContainer, LV_ALIGN_CENTER);
   lv_obj_set_flex_flow(useSSLContainer, LV_FLEX_FLOW_ROW);
   lv_obj_set_flex_align(useSSLContainer, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_START);
   lv_obj_remove_flag(useSSLContainer, LV_OBJ_FLAG_CLICKABLE);
   lv_obj_remove_flag(useSSLContainer, LV_OBJ_FLAG_SCROLLABLE);
   lv_obj_set_style_pad_row(useSSLContainer, 0, LV_PART_MAIN | LV_STATE_DEFAULT);
   lv_obj_set_style_pad_column(useSSLContainer, 10, LV_PART_MAIN | LV_STATE_DEFAULT);

   this->useSSLSwitch = lv_switch_create(useSSLContainer);
   lv_obj_set_width(this->useSSLSwitch, 50);
   lv_obj_set_height(this->useSSLSwitch, 25);
   lv_obj_set_align(this->useSSLSwitch, LV_ALIGN_CENTER);
   lv_obj_set_state(this->useSSLSwitch, LV_STATE_CHECKED, apiConfig.useSSL);

   this->labelForUseSSLSwitch = lv_label_create(useSSLContainer);
   lv_obj_set_width(this->labelForUseSSLSwitch, LV_SIZE_CONTENT);
   lv_obj_set_height(this->labelForUseSSLSwitch, LV_SIZE_CONTENT);
   lv_obj_set_align(this->labelForUseSSLSwitch, LV_ALIGN_CENTER);
   FirmwareI18n::setLabel(this->labelForUseSSLSwitch, FirmwareI18n::Message::UseSsl);
   lv_obj_set_style_text_color(this->labelForUseSSLSwitch, DisplayTheme::text(), LV_PART_MAIN | LV_STATE_DEFAULT);

   lv_obj_t *sslInfoLabel = lv_label_create(apiTab);
   lv_obj_set_width(sslInfoLabel, lv_pct(100));
   lv_obj_set_height(sslInfoLabel, LV_SIZE_CONTENT);
   lv_obj_set_align(sslInfoLabel, LV_ALIGN_CENTER);
   FirmwareI18n::setLabel(sslInfoLabel, FirmwareI18n::Message::SelfSignedCertificatesAreNotCurrentlySupportedAConnectionWithoutSslIsVeryInsecur);
   lv_obj_set_style_text_font(sslInfoLabel, &attractap_font_montserrat_latin1_18, LV_PART_MAIN);
   lv_obj_set_style_text_color(sslInfoLabel, DisplayTheme::warning(), LV_PART_MAIN | LV_STATE_DEFAULT);


   // Reset the locked certificate decision (ATT-714): once a cert worked it is
   // pinned forever, this is the only way to unpin it after a server cert change.
   this->resetCertButton = lv_button_create(apiTab);
   lv_obj_set_width(this->resetCertButton, LV_SIZE_CONTENT);
   lv_obj_set_height(this->resetCertButton, LV_SIZE_CONTENT);
   lv_obj_set_align(this->resetCertButton, LV_ALIGN_CENTER);
   lv_obj_remove_flag(this->resetCertButton, LV_OBJ_FLAG_SCROLLABLE);
   DisplayTheme::button(this->resetCertButton, DisplayTheme::warning());
   lv_obj_add_event_cb(this->resetCertButton, &ConnectionConfigurationScreen::onResetCertificateButtonEvent, LV_EVENT_CLICKED, this);

   this->resetCertLabel = lv_label_create(this->resetCertButton);
   lv_obj_set_align(this->resetCertLabel, LV_ALIGN_CENTER);
   FirmwareI18n::setLabel(this->resetCertLabel, FirmwareI18n::Message::ResetCertificate);
   lv_obj_set_style_text_font(this->resetCertLabel, &attractap_font_montserrat_latin1_18, LV_PART_MAIN);


   lv_obj_t *containerForSaveButton = this->createSaveContainer(apiTab);
   this->createSaveButton(containerForSaveButton);

}

void ConnectionConfigurationScreen::createDeviceTab(const DeviceConfig &deviceConfig)
{

   // Device tab
   lv_obj_t *deviceTab = FirmwareI18n::addTab(this->tabs, FirmwareI18n::Message::Device);
   // Tab labels are owned by LVGL's separate tab bar. Register their stable
   lv_obj_set_style_text_font(lv_tabview_get_tab_bar(this->tabs), &attractap_font_montserrat_latin1_18, LV_PART_MAIN);
   lv_obj_set_flex_flow(deviceTab, LV_FLEX_FLOW_COLUMN);
   lv_obj_set_flex_align(deviceTab, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START);

   this->labelForDevicePin = lv_label_create(deviceTab);
   lv_obj_set_width(this->labelForDevicePin, LV_SIZE_CONTENT);
   lv_obj_set_height(this->labelForDevicePin, LV_SIZE_CONTENT);
   lv_obj_set_align(this->labelForDevicePin, LV_ALIGN_CENTER);
   FirmwareI18n::setLabel(this->labelForDevicePin, FirmwareI18n::Message::DevicePinAlt);
   lv_obj_set_style_text_font(this->labelForDevicePin, &attractap_font_montserrat_latin1_18, LV_PART_MAIN);
   lv_obj_set_style_text_color(this->labelForDevicePin, DisplayTheme::text(), LV_PART_MAIN | LV_STATE_DEFAULT);
   this->labelForDevicePinDefaultColor = lv_obj_get_style_text_color(this->labelForDevicePin, LV_PART_MAIN | LV_STATE_DEFAULT);

   this->devicePin = lv_textarea_create(deviceTab);
   DisplayTheme::field(this->devicePin);
   lv_obj_set_width(this->devicePin, lv_pct(100));
   lv_obj_set_height(this->devicePin, LV_SIZE_CONTENT);
   lv_obj_set_align(this->devicePin, LV_ALIGN_CENTER);
   FirmwareI18n::setPlaceholder(this->devicePin, FirmwareI18n::Message::AtLeast4Digits);
   lv_textarea_set_one_line(this->devicePin, true);
   lv_obj_add_event_cb(this->devicePin, &ConnectionConfigurationScreen::onTextAreaEvent, LV_EVENT_ALL, this);
   lv_textarea_set_text(this->devicePin, deviceConfig.passCode.c_str());

   lv_obj_t *labelForBeeperEnabled = lv_label_create(deviceTab);
   lv_obj_set_width(labelForBeeperEnabled, LV_SIZE_CONTENT);
   lv_obj_set_height(labelForBeeperEnabled, LV_SIZE_CONTENT);
   lv_obj_set_align(labelForBeeperEnabled, LV_ALIGN_CENTER);
   FirmwareI18n::setLabel(labelForBeeperEnabled, FirmwareI18n::Message::Beeper);
   lv_obj_set_style_text_color(labelForBeeperEnabled, DisplayTheme::text(), LV_PART_MAIN | LV_STATE_DEFAULT);

   this->beeperEnabled = lv_switch_create(deviceTab);
   lv_obj_set_width(this->beeperEnabled, 50);
   lv_obj_set_height(this->beeperEnabled, 25);
   lv_obj_set_align(this->beeperEnabled, LV_ALIGN_CENTER);
   lv_obj_set_state(this->beeperEnabled, LV_STATE_CHECKED, deviceConfig.beeperEnabled);

#ifdef HAS_POWER_BUTTON
   // Power off (V4 hardware with SYS_EN latch only) — cuts battery power.
   PowerOffButton::create(deviceTab, [this]()
                          { if (this->onPowerOffCallback) this->onPowerOffCallback(); });
#endif

   lv_obj_t *containerForSaveButtonDevice = this->createSaveContainer(deviceTab);
   this->createSaveButton(containerForSaveButtonDevice);

   this->keyboard = lv_keyboard_create(this->screen);
   DisplayTheme::keyboard(this->keyboard);
   lv_obj_set_width(this->keyboard, lv_pct(100));
   lv_obj_set_height(this->keyboard, lv_pct(45));
   // Keeps the bottom keys clear of the device footer.
   lv_obj_set_style_margin_bottom(this->keyboard, ScreenChrome::Bottom, LV_PART_MAIN);
   lv_obj_set_align(this->keyboard, LV_ALIGN_CENTER);
   lv_obj_add_flag(this->keyboard, LV_OBJ_FLAG_HIDDEN);
   lv_obj_add_event_cb(this->keyboard, &ConnectionConfigurationScreen::onKeyboardEvent, LV_EVENT_ALL, this);

   // Default target
   lv_keyboard_set_textarea(this->keyboard, this->wifiSSID);

   this->pinInputPage.setOnCancelCallback([this]()
                                          { if (this->onCancelPinLockCallback) {
                                             this->onCancelPinLockCallback();
                                          } });

   this->pinInputPage.setOnConfirmCallback([this](std::string pin)
                                           { return this->onPinLockConfirmCallback(pin); });
}

void ConnectionConfigurationScreen::createWifiTab(const NetworkConfig &networkConfig)
{

   lv_obj_t *wifiTab = FirmwareI18n::addTab(this->tabs, FirmwareI18n::Message::WiFi);
   lv_obj_set_flex_flow(wifiTab, LV_FLEX_FLOW_COLUMN);
   lv_obj_set_flex_align(wifiTab, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START);

   lv_obj_t *labelForWifiSelectNetwork = lv_label_create(wifiTab);
   lv_obj_set_width(labelForWifiSelectNetwork, LV_SIZE_CONTENT);
   lv_obj_set_height(labelForWifiSelectNetwork, LV_SIZE_CONTENT);
   lv_obj_set_align(labelForWifiSelectNetwork, LV_ALIGN_CENTER);
   FirmwareI18n::setLabel(labelForWifiSelectNetwork, FirmwareI18n::Message::WiFiNetwork);
   lv_obj_set_style_text_color(labelForWifiSelectNetwork, DisplayTheme::text(), LV_PART_MAIN | LV_STATE_DEFAULT);

   this->wifiSelectNetwork = lv_dropdown_create(wifiTab);
   DisplayTheme::field(this->wifiSelectNetwork);
   FirmwareI18n::setDropdownOptions(this->wifiSelectNetwork, FirmwareI18n::Message::SearchingForWiFiNetworks);
   lv_obj_set_width(this->wifiSelectNetwork, lv_pct(100));
   lv_obj_set_height(this->wifiSelectNetwork, LV_SIZE_CONTENT);
   lv_obj_set_align(this->wifiSelectNetwork, LV_ALIGN_CENTER);
   lv_obj_add_flag(this->wifiSelectNetwork, LV_OBJ_FLAG_SCROLL_ON_FOCUS);
   lv_obj_add_event_cb(this->wifiSelectNetwork, &ConnectionConfigurationScreen::onWifiDropdownEvent, LV_EVENT_VALUE_CHANGED, this);

   this->labelForWifiSSID = lv_label_create(wifiTab);
   lv_obj_set_width(this->labelForWifiSSID, LV_SIZE_CONTENT);
   lv_obj_set_height(this->labelForWifiSSID, LV_SIZE_CONTENT);
   lv_obj_set_align(this->labelForWifiSSID, LV_ALIGN_CENTER);
   FirmwareI18n::setLabel(this->labelForWifiSSID, FirmwareI18n::Message::Ssid);
   lv_obj_set_style_text_color(this->labelForWifiSSID, DisplayTheme::text(), LV_PART_MAIN | LV_STATE_DEFAULT);
   this->labelForWifiSSIDDefaultColor = lv_obj_get_style_text_color(this->labelForWifiSSID, LV_PART_MAIN | LV_STATE_DEFAULT);


   this->wifiSSID = lv_textarea_create(wifiTab);
   DisplayTheme::field(this->wifiSSID);
   lv_obj_set_width(this->wifiSSID, lv_pct(100));
   lv_obj_set_height(this->wifiSSID, LV_SIZE_CONTENT);
   lv_obj_set_align(this->wifiSSID, LV_ALIGN_CENTER);
   FirmwareI18n::setPlaceholder(this->wifiSSID, FirmwareI18n::Message::SsidAlt);
   lv_textarea_set_one_line(this->wifiSSID, true);
   lv_obj_add_event_cb(this->wifiSSID, &ConnectionConfigurationScreen::onTextAreaEvent, LV_EVENT_ALL, this);
   lv_textarea_set_text(this->wifiSSID, networkConfig.ssid.c_str());

   this->labelForWifiPassword = lv_label_create(wifiTab);
   lv_obj_set_width(this->labelForWifiPassword, LV_SIZE_CONTENT);
   lv_obj_set_height(this->labelForWifiPassword, LV_SIZE_CONTENT);
   lv_obj_set_align(this->labelForWifiPassword, LV_ALIGN_CENTER);
   FirmwareI18n::setLabel(this->labelForWifiPassword, FirmwareI18n::Message::Password);
   lv_obj_set_style_text_color(this->labelForWifiPassword, DisplayTheme::text(), LV_PART_MAIN | LV_STATE_DEFAULT);
   this->labelForWifiPasswordDefaultColor = lv_obj_get_style_text_color(this->labelForWifiPassword, LV_PART_MAIN | LV_STATE_DEFAULT);


   this->wifiPassword = lv_textarea_create(wifiTab);
   DisplayTheme::field(this->wifiPassword);
   lv_obj_set_width(this->wifiPassword, lv_pct(100));
   lv_obj_set_height(this->wifiPassword, LV_SIZE_CONTENT);
   lv_obj_set_align(this->wifiPassword, LV_ALIGN_CENTER);
   FirmwareI18n::setPlaceholder(this->wifiPassword, FirmwareI18n::Message::PasswordAlt);
   lv_textarea_set_one_line(this->wifiPassword, true);
   lv_textarea_set_password_mode(this->wifiPassword, true);
   lv_obj_add_event_cb(this->wifiPassword, &ConnectionConfigurationScreen::onTextAreaEvent, LV_EVENT_ALL, this);
   lv_textarea_set_text(this->wifiPassword, networkConfig.password.c_str());

   lv_obj_t *containerForSaveButtonWifi = this->createSaveContainer(wifiTab);
   this->createSaveButton(containerForSaveButtonWifi);

   this->startWifiScan();

}
