// What the signed-in person may do with the resource now. The server decides again on every request.
#include "resourceDetailsScreen.hpp"

#include "../../../platform.hpp"

bool ResourceDetailsScreen::ownsActiveUsage() const
{
   return this->resourceCacheValid && this->userDetailsInitialized &&
          this->resourceCache.isOwnedBy(this->userDetailsCache.username, this->userDetailsCache.listPersonalized);
}

// Who may extend and end another person's session on a one-person machine, as the server decides it: managers,
// introducers, maintainers and the supervisor of that session. Shared machines have their own page for it.
bool ResourceDetailsScreen::managesForeignSession() const
{
   if (!this->resourceCacheValid || !this->userDetailsInitialized || this->ownsActiveUsage()) return false;
   const API::ResourceBrief &resource = this->resourceCache;
   const UserDetails &user = this->userDetailsCache;
   if (resource.type != RESOURCE_TYPE_MACHINE || resource.isMultiSession() || !resource.hasActiveUsage) return false;
   const auto *session = resource.listedSession(resource.activeUsageId);
   return user.isIntroducer || user.canManageResource || user.canEndOtherSessions ||
          (user.listPersonalized && session && session->canManage);
}

ResourceDetailsScreen::Access ResourceDetailsScreen::currentAccess() const
{
   Access result;
   if (!this->resourceCacheValid) return result;
   const API::ResourceBrief &resource = this->resourceCache;
   const UserDetails &user = this->userDetailsCache;
   result.door = resource.type == RESOURCE_TYPE_DOOR;
   result.multi = resource.isMultiSession();
   result.maintenance = resource.isUnderMaintenance;
   result.fault = !resource.isHealthy;
   result.owns = this->ownsActiveUsage();
   result.usedByOther = !result.door && !result.multi && resource.hasActiveUsage && !result.owns;
   if (!this->userDetailsInitialized) return result;

   const bool trusted = user.hasIntroduction || user.isIntroducer || user.canManageResource;
   const bool maintainer = resource.accessKnown ? resource.canManageMaintenance : user.isIntroducer || user.canManageResource;
   // Parallel sessions: a start needs a free place and no session of one's own; there is no takeover.
   const bool placeFree = result.multi ? resource.canStart : !resource.hasActiveUsage;
   // While blocked only maintainers may use the resource.
   const bool mayUse = result.blocked() ? maintainer : trusted || (user.requiresSupervisor && placeFree);

   if (result.door) result.doorButtons = mayUse;
   else
   {
      result.start = mayUse && placeFree;
      result.stop = result.owns;
      result.takeOver = result.usedByOther && resource.allowTakeOver && trusted && (!result.blocked() || maintainer);
      // Not tied to allowTakeOver: an introducer can both take over and force-stop.
      result.stopOther = result.usedByOther && this->managesForeignSession();
      result.extend = resource.hasAutoEnd && resource.hasActiveUsage && (result.owns || result.stopOther);
      result.billed = user.listPersonalized && !user.billingCurrency.empty();
   }

   result.needsIntroduction = !user.hasIntroduction && !result.blocked();
   // Only a list for the signed-in person says whether they may ask.
   if (result.needsIntroduction && user.listPersonalized &&
       resource.introductionRequest.state == IntroductionRequestInfo::State::Allowed)
   {
      result.mayRequestIntroduction = true;
      result.requestedIntroduction = resource.introductionRequest.requestedAt > 0;
   }
   return result;
}
