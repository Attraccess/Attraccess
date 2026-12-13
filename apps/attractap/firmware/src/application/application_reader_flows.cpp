// The flows of a signed-in person over the resource details: introductions and documentation (ATT-1568). What they
// need from the application, and how long the person stays signed in meanwhile.
// FEATURE: application-reader-flows

#include "application.hpp"
#include "../platform.hpp"

#ifdef HAS_LVGL_DISPLAY
void Application::setupReaderFlowCallbacks() {
  // The answers come on the websocket task; the flows run on the LVGL task.
  this->api.setIntroductionReplyCallback([this](const API::IntroductionReply &reply) {
    struct Payload { Application *self; API::IntroductionReply reply; };
    Display::asyncCall([](void *data) {
      const std::unique_ptr<Payload> payload(static_cast<Payload *>(data));
      payload->self->introduction.onReply(payload->reply);
    }, new Payload{this, reply});
  });
  this->api.setDocumentationCallbacks(
      [this](std::shared_ptr<const API::DocumentationReply> reply) {
        struct Payload { Application *self; std::shared_ptr<const API::DocumentationReply> reply; };
        Display::asyncCall([](void *data) {
          const std::unique_ptr<Payload> payload(static_cast<Payload *>(data));
          payload->self->documentation.onReply(payload->reply);
        }, new Payload{this, std::move(reply)});
      },
      [this](std::shared_ptr<const API::DocumentationImageChunk> piece) {
        struct Payload { Application *self; std::shared_ptr<const API::DocumentationImageChunk> piece; };
        Display::asyncCall([](void *data) {
          const std::unique_ptr<Payload> payload(static_cast<Payload *>(data));
          payload->self->documentation.onPicture(payload->piece);
        }, new Payload{this, std::move(piece)});
      });
  this->api.setResourceImageCallback([this](std::shared_ptr<const API::ResourceImageChunk> chunk) {
    struct Payload { Application *self; std::shared_ptr<const API::ResourceImageChunk> chunk; };
    Display::asyncCall([](void *data) {
      const std::unique_ptr<Payload> payload(static_cast<Payload *>(data));
      payload->self->resourcePictures.onChunk(payload->chunk);
    }, new Payload{this, std::move(chunk)});
  });
  ResourcePicture::setSource(&this->resourcePictures);
}

void Application::tickReaderFlows(uint32_t now) {
  this->introduction.tick(now);
  this->documentation.tick(now);
}

void Application::resetReaderFlows() {
  this->introduction.reset();
  this->documentation.reset();
}

uint32_t Application::sessionTimeoutMs() const {
  // Reading needs time, and the person to introduce has a minute to get their card out.
  if (this->documentation.isReading()) return this->DOCUMENTATION_TIMEOUT_MS;
  if (this->introduction.waitsForCard()) return this->INTRODUCTION_CARD_TIMEOUT_MS;
  return this->UNLOCKED_TIMEOUT_MS;
}

const API::ResourceBrief *Application::flowResource(uint32_t resourceId) const {
  // Only a list personalised for the card holder says what they may do.
  if (!this->unlocked || this->cardAuthenticationData.username != this->resourceList.authenticatedUsername) return nullptr;
  for (uint16_t i = 0; i < this->resourceList.count; ++i)
    if (this->resourceList.items[i].id == resourceId) return &this->resourceList.items[i];
  return nullptr;
}

const std::string &Application::flowUsername() const { return this->cardAuthenticationData.username; }
void Application::pauseSignOut() { this->beginActionPause(); }
void Application::resumeSignOut() { this->endActionPause(); }
void Application::restartSignOut() { this->restartSessionTimeout(); }
void Application::refreshResources() { this->api.requestResourceList(); }
void Application::dropCardConversation() { this->cardRelay.cancel(); }

void Application::showFlowStatus(StatusScreen::Config config) { this->showStatus(std::move(config)); }

void Application::leaveFlow() {
  if (this->unlocked) this->restartSessionTimeout();
  if (!Display::returnFromTransient()) this->rerouteRequested = true;
}

void Application::leaveFlowToManage() {
  if (this->unlocked) this->restartSessionTimeout();
  this->openManage();
}

// Introducing somebody by card, and a mass introduction: in "Manage" (ATT-1567) of whoever may introduce here.
void Application::addIntroductionTiles(const API::ResourceBrief &resource, std::vector<ManageTile> &tiles) {
  if (!resource.introductionManagement.allowed) return;
  using FirmwareI18n::Message;
  const uint32_t id = resource.id;

  ManageTile grant;
  grant.title = Message::GrantIntroduction;
  grant.context = Message::GrantIntroductionHint;
  grant.onTap = [this, id] { this->introduction.openGrant(id); };
  tiles.push_back(std::move(grant));

  ManageTile mass;
  mass.title = Message::MassIntroduction;
  mass.context = Message::MassIntroductionHint;
  mass.onTap = [this, id] { this->introduction.openMassStart(id); };
  tiles.push_back(std::move(mass));
}
#endif
