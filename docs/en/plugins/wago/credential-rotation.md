# WAGO controller credentials

> [!NOTE]
> Only available when the **WAGO** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

Attraccess creates and stores these credentials for each controller. Passwords and keys are encrypted and never written to logs or the audit log.

| Credential               | Used for                                             | How to replace it                                                                                                                                         |
| ------------------------ | ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MQTT login               | The controller's connection to the MQTT server       | **Change connection** in the **Controller** card and save with the same server and address: the controller gets a new password and restarts its software. |
| SSH key                  | Attraccess's root access for updates and changes     | [Remove the controller](plugins/wago/cc100-runtime.md#remove-a-controller) and set it up again.                                                           |
| Root password            | Local access to the controller; SSH does not take it | **Set up again** sets a new one. **Show root password** reveals it and records this in the [audit log](plugins/wago/audit-integration.md).                |
| Enrollment and setup key | The [setup](plugins/wago/cc100-commissioning.md)     | Single use and short lived. **Stop setup** revokes the enrollment at once.                                                                                |

**MQTT logins left behind.** When Attraccess cannot delete an old MQTT login, after a change of MQTT server or a removal, a notice names the login and the MQTT server. It keeps working there until you delete it. Delete the user and its permissions on that server.

If a credential may have leaked, see the [recovery runbooks](plugins/wago/recovery-runbooks.md#_2-credential-compromise).
