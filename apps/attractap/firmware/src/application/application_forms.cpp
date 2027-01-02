// Resource usage form flow: paging cursor, field rendering, page submission
// FEATURE: application-form-flow

#include "application.hpp"
#include "form_request_gate.hpp"
#include <string>

#ifdef HAS_LVGL_DISPLAY
// The form action of the pending start, takeover, stop or project switch.
API::ResourceUsageFormActionType Application::pendingFormAction() const {
  switch (this->pendingActionType) {
  case PENDING_ACTION_START_SESSION:
    return this->pendingActionIsTakeover ? API::ResourceUsageFormActionType::TAKEOVER
                                         : API::ResourceUsageFormActionType::START;
  case PENDING_ACTION_STOP_SESSION:
    return API::ResourceUsageFormActionType::END;
  case PENDING_ACTION_SWITCH_PROJECT:
    return this->pendingProjectChangeMode == API::ProjectChangeMode::SPLIT
               ? API::ResourceUsageFormActionType::PROJECT_SWITCH
               : API::ResourceUsageFormActionType::PROJECT_REASSIGN;
  default:
    return API::ResourceUsageFormActionType::UNKNOWN;
  }
}

void Application::handleFormsRequest(
    const API::ResourceUsageFormRequest &request) {
  // Duplicates and retries must not reset or reopen a form; the request for a
  // re-sent action is the next batch of forms (see form_request_gate.hpp).
  const API::ResourceUsageFormActionType expectedAction = this->pendingFormAction();
  const FormRequestGate::State gate{
      this->api.isCurrentResourceAction(request.requestId),
      this->pendingActionType != PENDING_ACTION_NONE,
      request.resourceId == this->pendingActionResourceId && request.action == expectedAction,
      this->hasPendingFormRequest,
      this->formFlowSubmitted,
      request.requestId,
      this->pendingFormRequest.requestId,
  };
  if (!FormRequestGate::accepts(gate)) {
    return;
  }
  // The session of a switch changed while its forms were on their way: answers to them would be refused (ATT-1459).
  if (this->projectSwitchFormsAreStale(request)) return;
  this->formFlowSubmitted = false;
  // This runs on the LVGL thread, which owns all pending-action state.
  this->pendingFormRequest = request;
  this->pendingFormRequestResourceId = request.resourceId;
  this->pendingFormRequestAction = request.action;
  this->hasPendingServerFormFlow = true;
  this->hasPendingFormRequest = true;
  this->formCursorFormIdx = 0;
  this->formCursorOffset = 0;
  this->clearFormPageCache();
  this->awaitingFieldRender = false;
  if (this->returnToListAfterAction) {
    this->resourceIsSelected = true;
    this->state = APPLICATION_STATE_UNLOCKED;
    Display::resourceListScreen.hideActionProgress();
    Display::transitionToScreen(&Display::resourceDetailsScreen);
  }
  this->hideReaderActionProgress();
  Display::formsScreen.showForm(this->pendingFormRequest);
  Display::transitionToScreen(&Display::formsScreen);
  this->requestCurrentFormField();
}

void Application::handleFormFields(const API::ResourceUsageFormFieldsPage &page) {
  if (!this->hasPendingFormRequest) {
    return;
  }

  // Always cache the page (covers both the awaited current field and prefetched
  // neighbours). renderFormFieldPage reads from the stable cache slot, never the
  // shared scratch buffer, so the displayed page survives later prefetch traffic.
  FormPageCacheEntry *entry = this->storeFormPageCache(page);
  if (!entry) {
    return;
  }

  // The answer to a count poll for the open image field: update the count (and the QR code if its link changed) in
  // place. The page is never rebuilt, so nothing the user typed or scrolled on it is lost.
  if (!this->awaitingFieldRender && this->formImagePolling && page.fieldCount > 0 &&
      page.fields[0].type == API::ResourceUsageFormFieldType::IMAGE &&
      this->formCursorFormIdx < this->pendingFormRequest.formCount &&
      page.formId == this->pendingFormRequest.forms[this->formCursorFormIdx].id &&
      page.offset == this->formCursorOffset) {
    this->formImagePollInFlight = false;
    Display::formsScreen.updateImageField(entry->page.fields[0]);
    return;
  }

  // Render only when this page is the one the user is actually waiting on.
  if (this->awaitingFieldRender &&
      this->formCursorFormIdx < this->pendingFormRequest.formCount) {
    uint32_t currentFormId =
        this->pendingFormRequest.forms[this->formCursorFormIdx].id;
    if (page.formId == currentFormId && page.offset == this->formCursorOffset) {
      this->awaitingFieldRender = false;
      this->renderFormFieldPage(entry->page);
      this->prefetchNextFormField();
    }
  }
}

// While the open page is an image field, ask the server for its count every few seconds: the phone uploads straight
// to the server, which keeps the count, so this works whichever API instance took the upload.
void Application::pollFormImageCount() {
  if (!this->formImagePolling) return;
  if (!this->hasPendingFormRequest || this->awaitingFieldRender || this->formPageSubmitPending ||
      !Display::isActive(&Display::formsScreen) ||
      this->formCursorFormIdx >= this->pendingFormRequest.formCount) {
    return;
  }
  const uint32_t now = millis();
  if (static_cast<int32_t>(now - this->formImagePollAt) < 0) return;
  // A slow server must not pile up requests: wait for the answer to the last one, unless it got lost.
  if (this->formImagePollInFlight && now - this->formImagePollSentAt < FORM_IMAGE_POLL_TIMEOUT_MS) return;
  this->formImagePollAt = now + FORM_IMAGE_POLL_MS;
  this->formImagePollInFlight = true;
  this->formImagePollSentAt = now;
  this->api.requestFormFields(this->pendingFormRequest.resourceId, this->pendingFormRequest.action,
                              this->pendingFormRequest.forms[this->formCursorFormIdx].id, this->formCursorOffset,
                              API::MAX_FORM_PAGE_FIELDS);
}

void Application::onActionResult(const std::string &eventType) {
  if (eventType == "START_RESOURCE_USAGE_SESSION" ||
      eventType == "STOP_RESOURCE_USAGE_SESSION" || eventType == "SWITCH_SESSION_PROJECT") {
    this->pendingActionType = PENDING_ACTION_NONE;
    this->hasPendingFormRequest = false;
    this->hasPendingServerFormFlow = false;
    this->formFlowSubmitted = false;
    this->formImagePolling = false;
    this->pendingActionMaintenanceReason.clear();
    this->leaveForms();
  }
}

#endif

// Resource usage form flow: paging cursor, field rendering, page submission
// FEATURE: application-form-flow

#ifdef HAS_LVGL_DISPLAY
Application::FormPageCacheEntry *Application::findFormPageCache(uint32_t formId,
                                                               uint32_t offset) {
  for (uint8_t i = 0; i < FORM_PAGE_CACHE_SIZE; ++i) {
    FormPageCacheEntry &entry = this->formPageCache[i];
    if (entry.valid && entry.formId == formId && entry.offset == offset) {
      entry.lru = ++this->formCacheTick;
      return &entry;
    }
  }
  return nullptr;
}

Application::FormPageCacheEntry *
Application::storeFormPageCache(const API::ResourceUsageFormFieldsPage &page) {
  FormPageCacheEntry *slot = this->findFormPageCache(page.formId, page.offset);
  if (!slot) {
    // Reuse an empty slot, else evict the least-recently-used entry.
    slot = &this->formPageCache[0];
    for (uint8_t i = 0; i < FORM_PAGE_CACHE_SIZE; ++i) {
      if (!this->formPageCache[i].valid) {
        slot = &this->formPageCache[i];
        break;
      }
      if (this->formPageCache[i].lru < slot->lru) {
        slot = &this->formPageCache[i];
      }
    }
  }
  slot->valid = true;
  slot->formId = page.formId;
  slot->offset = page.offset;
  slot->lru = ++this->formCacheTick;
  slot->page = page;
  return slot;
}

void Application::invalidateFormPageCache(uint32_t formId, uint32_t offset) {
  for (uint8_t i = 0; i < FORM_PAGE_CACHE_SIZE; ++i) {
    FormPageCacheEntry &entry = this->formPageCache[i];
    if (entry.valid && entry.formId == formId && entry.offset == offset) {
      entry.valid = false;
    }
  }
}

void Application::clearFormPageCache() {
  for (uint8_t i = 0; i < FORM_PAGE_CACHE_SIZE; ++i) {
    this->formPageCache[i].valid = false;
  }
  this->formCacheTick = 0;
}

void Application::renderFormFieldPage(
    const API::ResourceUsageFormFieldsPage &page) {
  bool canGoBack = this->globalFormFieldNumber() > 1;
  this->formImagePolling =
      page.fieldCount > 0 && page.fields[0].type == API::ResourceUsageFormFieldType::IMAGE;
  this->formImagePollAt = millis() + FORM_IMAGE_POLL_MS;
  this->formImagePollInFlight = false;
  Display::formsScreen.renderFormField(
      page, canGoBack, this->isLastFormField(), this->globalFormFieldNumber(),
      this->totalFormFields());
}

bool Application::computeNextFormCursor(uint8_t &formIdx,
                                        uint32_t &offset) const {
  formIdx = this->formCursorFormIdx;
  offset = this->formCursorOffset + API::MAX_FORM_PAGE_FIELDS;
  if (formIdx < this->pendingFormRequest.formCount &&
      offset >= this->pendingFormRequest.forms[formIdx].fieldCount) {
    formIdx++;
    offset = 0;
  }
  while (formIdx < this->pendingFormRequest.formCount &&
         this->pendingFormRequest.forms[formIdx].fieldCount == 0) {
    formIdx++;
    offset = 0;
  }
  return formIdx < this->pendingFormRequest.formCount;
}

void Application::prefetchNextFormField() {
  if (!this->hasPendingFormRequest) {
    return;
  }
  // Never issue a prefetch while the current field's GET is still outstanding —
  // a second in-flight request could overwrite the shared scratch buffer and the
  // awaited render would be lost.
  if (this->awaitingFieldRender) {
    return;
  }
  uint8_t nextFormIdx = 0;
  uint32_t nextOffset = 0;
  if (!this->computeNextFormCursor(nextFormIdx, nextOffset)) {
    return; // current field is the last one
  }
  uint32_t formId = this->pendingFormRequest.forms[nextFormIdx].id;
  if (this->findFormPageCache(formId, nextOffset)) {
    return; // already cached
  }
  this->api.requestFormFields(this->pendingFormRequest.resourceId,
                              this->pendingFormRequest.action, formId, nextOffset,
                              API::MAX_FORM_PAGE_FIELDS);
}
#endif

// Resource usage form flow: paging cursor, field rendering, page submission
// FEATURE: application-form-flow

#ifdef HAS_LVGL_DISPLAY
uint32_t Application::totalFormFields() const {
  uint32_t total = 0;
  for (uint8_t i = 0;
       i < this->pendingFormRequest.formCount && i < API::MAX_FORMS_PER_REQUEST;
       ++i) {
    total += this->pendingFormRequest.forms[i].fieldCount;
  }
  return total;
}

uint32_t Application::globalFormFieldNumber() const {
  uint32_t number = 0;
  for (uint8_t i = 0;
       i < this->formCursorFormIdx && i < API::MAX_FORMS_PER_REQUEST; ++i) {
    number += this->pendingFormRequest.forms[i].fieldCount;
  }
  return number + this->formCursorOffset + 1;
}

bool Application::isLastFormField() const {
  // Last when no later field exists in this or any subsequent form.
  if (this->formCursorFormIdx >= this->pendingFormRequest.formCount) {
    return true;
  }
  if (this->formCursorOffset + 1 <
      this->pendingFormRequest.forms[this->formCursorFormIdx].fieldCount) {
    return false;
  }
  for (uint8_t i = this->formCursorFormIdx + 1;
       i < this->pendingFormRequest.formCount && i < API::MAX_FORMS_PER_REQUEST;
       ++i) {
    if (this->pendingFormRequest.forms[i].fieldCount > 0) {
      return false;
    }
  }
  return true;
}

void Application::requestCurrentFormField() {
  // Skip forms that carry no fields, finish when the cursor runs past the end.
  while (this->formCursorFormIdx < this->pendingFormRequest.formCount &&
         this->pendingFormRequest.forms[this->formCursorFormIdx].fieldCount ==
             0) {
    this->formCursorFormIdx++;
    this->formCursorOffset = 0;
  }
  if (this->formCursorFormIdx >= this->pendingFormRequest.formCount) {
    this->finishFormFlow();
    return;
  }
  const API::ResourceUsageFormMeta &form =
      this->pendingFormRequest.forms[this->formCursorFormIdx];

  // Serve from cache when available (instant); otherwise fetch and wait. An image field is always fetched again:
  // its count and its link (the server issues a fresh one once the old one expired) change while the page is away.
  FormPageCacheEntry *cached =
      this->findFormPageCache(form.id, this->formCursorOffset);
  if (cached && cached->page.fieldCount > 0 &&
      cached->page.fields[0].type == API::ResourceUsageFormFieldType::IMAGE) {
    cached->valid = false;
    cached = nullptr;
  }
  if (cached) {
    this->awaitingFieldRender = false;
    this->renderFormFieldPage(cached->page);
    this->prefetchNextFormField();
    return;
  }

  this->awaitingFieldRender = true;
  this->api.requestFormFields(this->pendingFormRequest.resourceId,
                              this->pendingFormRequest.action, form.id,
                              this->formCursorOffset, API::MAX_FORM_PAGE_FIELDS);
}

void Application::advanceFormCursor() {
  this->formCursorOffset += API::MAX_FORM_PAGE_FIELDS;
  if (this->formCursorFormIdx < this->pendingFormRequest.formCount &&
      this->formCursorOffset >=
          this->pendingFormRequest.forms[this->formCursorFormIdx].fieldCount) {
    this->formCursorFormIdx++;
    this->formCursorOffset = 0;
  }
}

void Application::retreatFormCursor() {
  if (this->formCursorOffset > 0) {
    this->formCursorOffset--;
  } else {
    if (this->formCursorFormIdx == 0) {
      return;
    }
    int16_t idx = static_cast<int16_t>(this->formCursorFormIdx) - 1;
    while (idx >= 0 && this->pendingFormRequest.forms[idx].fieldCount == 0) {
      idx--;
    }
    if (idx < 0) {
      return;
    }
    this->formCursorFormIdx = static_cast<uint8_t>(idx);
    this->formCursorOffset = this->pendingFormRequest.forms[idx].fieldCount - 1;
  }
  this->requestCurrentFormField();
}
#endif

// Resource usage form flow: paging cursor, field rendering, page submission
// FEATURE: application-form-flow

#ifdef HAS_LVGL_DISPLAY
void Application::handleFormPageNext(const API::FormPageSubmission &page) {
  if (!this->hasPendingFormRequest) {
    return;
  }
  this->formPageSubmitPending = true;
  this->api.submitFormPage(this->pendingFormRequest.resourceId,
                           this->pendingFormRequest.action, page);
}

void Application::handleFormPageResult(
    const API::ResourceUsageFormPageResult &result) {
  if (!this->hasPendingFormRequest) {
    return;
  }
  this->formPageSubmitPending = false;
  if (result.valid) {
    // The submitted field's draft value changed server-side; drop its cached copy
    // so navigating back re-fetches the persisted answer instead of a stale one.
    this->invalidateFormPageCache(result.formId, result.offset);
    this->advanceFormCursor();
    this->requestCurrentFormField();
  } else {
    Display::formsScreen.showFormPageErrors(result);
  }
}

void Application::handleFormPageBack() {
  if (!this->hasPendingFormRequest) {
    return;
  }
  this->retreatFormCursor();
}

void Application::finishFormFlow() {
  this->hasPendingFormRequest = false;
  this->formImagePolling = false;
  this->formPageSubmitPending = false;
  this->formFlowSubmitted = true;
  this->leaveForms();
  this->pendingUiStartedAt = millis();
  this->showReaderActionProgress(FirmwareI18n::Message::SubmittingForm);

  if (this->pendingActionType == PENDING_ACTION_START_SESSION) {
    this->api.startResourceUsageSession(this->pendingActionResourceId,
                                        this->pendingActionProjectId, this->pendingActionIsTakeover, nullptr, nullptr,
                                        this->pendingActionEstimateMinutes);
  } else if (this->pendingActionType == PENDING_ACTION_STOP_SESSION) {
    this->api.stopResourceUsageSession(this->pendingActionResourceId, this->pendingActionUsageId,
                                       this->pendingActionMaintenanceReason.c_str(), this->pendingActionForce);
  } else if (this->pendingActionType == PENDING_ACTION_SWITCH_PROJECT) {
    this->api.switchSessionProject(this->pendingActionResourceId, this->pendingActionUsageId, this->pendingActionProjectId,
                                   this->projectSwitchFromProjectId, this->pendingProjectChangeMode);
  } else {
    this->handleFormsCancel();
  }
}

void Application::clearFormFlow() {
  this->hasPendingFormRequest = false;
  this->formImagePolling = false;
  this->formFlowSubmitted = false;
  this->resetPendingAction();
  this->hasPendingServerFormFlow = false;
  this->pendingFormRequestResourceId = 0;
  this->pendingFormRequestAction = API::ResourceUsageFormActionType::UNKNOWN;
  this->pendingFormFieldsReady = false;
  this->pendingFormPageResultReady = false;
  this->formCursorFormIdx = 0;
  this->formCursorOffset = 0;
  this->clearFormPageCache();
  this->awaitingFieldRender = false;
}

void Application::handleFormsCancel() {
  if (this->hasPendingServerFormFlow) {
    this->api.cancelForm(this->pendingFormRequestResourceId,
                         this->pendingFormRequestAction);
  } else if (this->pendingActionType != PENDING_ACTION_NONE) {
    // A form request may still be waiting for the LVGL callback. Cancel against
    // the action identity now so its server-side draft cannot survive locally
    // clearing the pending action.
    const API::ResourceUsageFormActionType action = this->pendingFormAction();
    if (action != API::ResourceUsageFormActionType::UNKNOWN) {
      this->api.cancelForm(this->pendingActionResourceId, action);
    }
  }
  this->clearFormFlow();
  // Finishing first: an action started on the list goes back to the list, not the details.
  this->finishReaderAction(false);
  this->leaveForms();
  if (!this->waitingForResourceRefresh) {
    this->hideReaderActionProgress();
    this->endActionPause();
  }
}
#endif
