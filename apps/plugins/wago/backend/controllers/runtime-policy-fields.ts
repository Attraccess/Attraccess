/**
 * The runtime-policy part of a desired-configuration message. A runtime installed by hand reports no image ID: a
 * policy naming an empty one is invalid there and would make it drop the whole message, configuration included.
 */
export function runtimePolicyFields(policy: { desired: string; runtimePolicyToken?: string } | undefined) {
  return policy?.desired ? { runtimeImageId: policy.desired, runtimePolicyToken: policy.runtimePolicyToken } : {};
}
