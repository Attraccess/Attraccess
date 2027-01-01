import { Button, SelectableCardList, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Form, Input, Label, Spinner, TextField, Description, FieldError } from '@heroui/react';
import { useEffect, useRef, useState } from 'react';
import { isPrivateIpv4 } from '../../../shared/private-address';
import { useDiscoveryQuery } from '../api/queries';
import { useWagoTranslations } from '../i18n';
import { ControllerPicture } from './ControllerPicture';
import { NothingFound } from './NothingFound';
import { RangeForm } from './RangeForm';
import { UnfinishedSetups } from './UnfinishedSetups';

interface FindStepProps {
  /** The user came back from another screen, whose control had the focus. */
  takeFocus: boolean;
  onSelect: (address: string) => void;
  onOpen: (setupId: number) => void;
  onCancel: () => void;
}

/** Searches for controllers by itself; one that is not listed can be entered by its address. */
export function FindStep({ takeFocus, onSelect, onOpen, onCancel }: FindStepProps) {
  const { t } = useWagoTranslations();
  const [range, setRange] = useState('');
  const [address, setAddress] = useState<string | null>(null);
  const [left, setLeft] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const discovery = useDiscoveryQuery(range);
  const found = discovery.data?.controllers ?? [];
  const searching = discovery.isFetching;
  const typed = address?.trim() ?? '';
  const listed = found.some((item) => item.address === selected) ? selected : null;
  const target = address === null ? listed : isPrivateIpv4(typed) ? typed : null;
  const failed = !searching && discovery.isError;
  const searched = !searching && !failed && discovery.data !== undefined;
  const nothing = searched && found.length === 0 && address === null;
  // Always there, so it also keeps the focus of a button that goes away.
  const status = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (takeFocus) status.current?.focus();
  }, [takeFocus]);
  const searchAgain = () => {
    status.current?.focus();
    void discovery.refetch();
  };
  // A range that was entered stays on screen, so that it can be corrected.
  const askRange = !!range || !!discovery.data?.rangeUnknown;

  return (
    <div className="wg:flex wg:flex-col wg:gap-4">
      <UnfinishedSetups onOpen={onOpen} />
      {!nothing && (
        <p className="wg:text-muted">
          {t('setup.find.intro')} {searching && t('setup.find.looking')}
        </p>
      )}
      <div
        ref={status}
        role="status"
        tabIndex={-1}
        className={nothing ? 'wg:sr-only' : 'wg:flex wg:items-center wg:gap-3 wg:outline-none'}
      >
        {searching && (
          <>
            <Spinner size="sm" aria-hidden />
            {t('setup.find.searching')}
          </>
        )}
        {searched && found.length === 0 && t('setup.none.title')}
        {searched && found.length === 1 && t('setup.find.found.one')}
        {searched && found.length > 1 && t('setup.find.found.many', { count: found.length })}
      </div>
      {nothing ? (
        <NothingFound onEnterAddress={() => setAddress('')} onSearchAgain={searchAgain} />
      ) : (
        <>
          {failed && (
            <div role="alert" className="wg:flex wg:flex-col wg:items-start wg:gap-2">
              <StatusAlert status="danger" title={t('setup.find.failed')} />
              <Button variant="secondary" onPress={searchAgain}>
                {t('setup.none.again')}
              </Button>
            </div>
          )}
          {found.length > 0 && (
            <SelectableCardList
              aria-label={t('setup.find.cards')}
              selectionMode="single"
              selectedId={address === null ? listed : null}
              onSelectionChange={(id) => {
                setAddress(null);
                setSelected(id);
              }}
              items={found}
              getItemId={(item) => item.address}
              isItemDisabled={(item) => item.registeredAs !== null}
              getItemTextValue={(item) => item.address}
              renderItem={(item) => (
                <div className="wg:flex wg:flex-col wg:items-center wg:gap-1 wg:text-center">
                  <ControllerPicture className="wg:size-32 wg:object-contain" />
                  <span className="wg:font-semibold">{t('setup.find.controller')}</span>
                  <span className="wg:max-w-full wg:text-sm wg:wrap-anywhere wg:text-muted">
                    {item.registeredAs === null
                      ? t('setup.find.new', { address: item.address })
                      : t('setup.find.registered', { name: item.registeredAs })}
                  </span>
                </div>
              )}
            />
          )}
        </>
      )}
      {askRange && <RangeForm onSearch={(next) => (next === range ? searchAgain() : setRange(next))} />}
      <Form
        className="wg:flex wg:flex-col wg:gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (target) onSelect(target);
        }}
      >
        {address !== null && (
          <TextField
            autoFocus
            className="wg:max-w-sm"
            value={address}
            onChange={setAddress}
            onBlur={() => setLeft(true)}
            onKeyDown={(event) => event.key === 'Enter' && setLeft(true)}
            isInvalid={!!typed && !isPrivateIpv4(typed) && (left || typed.length > 6)}
          >
            <Label>{t('setup.find.address')}</Label>
            <Input />
            <Description>{t('setup.find.addressHint')}</Description>
            <FieldError>{t('setup.find.addressError')}</FieldError>
          </TextField>
        )}
        {!nothing && (
          <div className="wg:flex wg:flex-wrap wg:gap-2">
            {address === null && (
              <Button variant="ghost" onPress={() => setAddress('')}>
                {t('setup.find.notListed')}
              </Button>
            )}
            {searched && (
              <Button variant="ghost" onPress={searchAgain}>
                {t('setup.none.again')}
              </Button>
            )}
          </div>
        )}
        {!nothing && (
          <div className="wg:flex wg:justify-end wg:gap-2">
            <Button variant="secondary" onPress={onCancel}>
              {t('setup.find.cancel')}
            </Button>
            <Button type="submit" isDisabled={!target}>
              {t('setup.find.continue')}
            </Button>
          </div>
        )}
      </Form>
    </div>
  );
}
