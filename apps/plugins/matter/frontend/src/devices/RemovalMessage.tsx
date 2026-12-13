import { FlowsUsingDevice } from './FlowsUsingDevice';

/** What removing a device means, and which flows use it. */
export function RemovalMessage({ nodeId, text }: Readonly<{ nodeId: string; text: string }>) {
  return (
    <div className="mt:flex mt:flex-col mt:gap-3">
      <p>{text}</p>
      <FlowsUsingDevice nodeId={nodeId} />
    </div>
  );
}
