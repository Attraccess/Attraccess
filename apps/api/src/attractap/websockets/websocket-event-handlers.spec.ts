import { buildEventHandlers, type EventHandlerDeps } from './websocket-event-handlers';
import { AttractapEventType, type AttractapEvent, type AuthenticatedWebSocket } from './websocket.types';

describe('reader events of introductions and documentation', () => {
  const socket = {} as AuthenticatedWebSocket;
  const handlers = {
    introductionHandlers: {
      documentation: { handleGetDocumentation: jest.fn(), handleGetDocumentationImage: jest.fn() },
      request: { handleRequestIntroduction: jest.fn() },
      grant: { handleConfirm: jest.fn() },
      massStart: { handleStart: jest.fn() },
    },
    massIntroductionHandler: { handleFinish: jest.fn() },
    rejectServerEvent: jest.fn(),
  };
  const { documentation, request, grant, massStart } = handlers.introductionHandlers;
  const all = [
    documentation.handleGetDocumentation,
    documentation.handleGetDocumentationImage,
    request.handleRequestIntroduction,
    grant.handleConfirm,
    massStart.handleStart,
    handlers.massIntroductionHandler.handleFinish,
    handlers.rejectServerEvent,
  ];

  beforeEach(() => jest.clearAllMocks());

  it.each([
    [AttractapEventType.GET_DOCUMENTATION, documentation.handleGetDocumentation],
    [AttractapEventType.GET_DOCUMENTATION_IMAGE, documentation.handleGetDocumentationImage],
    [AttractapEventType.REQUEST_INTRODUCTION, request.handleRequestIntroduction],
    [AttractapEventType.CONFIRM_INTRODUCTION_GRANT, grant.handleConfirm],
    [AttractapEventType.START_MASS_INTRODUCTION, massStart.handleStart],
    [AttractapEventType.MASS_INTRODUCTION_FINISH, handlers.massIntroductionHandler.handleFinish],
    // Only the server sends these.
    [AttractapEventType.INTRODUCTION_GRANT_CARD, handlers.rejectServerEvent],
    [AttractapEventType.MASS_INTRODUCTION_UPDATE, handlers.rejectServerEvent],
  ])('%s reaches its handler and no other', async (type, handler) => {
    const data = { type, payload: { resourceId: 5 } } as AttractapEvent['data'];
    await buildEventHandlers(handlers as unknown as EventHandlerDeps)[type](socket, data);
    expect(handler).toHaveBeenCalledWith(socket, data);
    expect(all.filter((mock) => mock.mock.calls.length)).toEqual([handler]);
  });
});
