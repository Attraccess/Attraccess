import { Button, SelectableCardList, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Form, Input, Label, Spinner, TextField, Description, FieldError } from '@heroui/react';
import { useState } from 'react';
import { useDiscoveryQuery } from '../api/queries';
import { useWagoTranslations } from '../i18n';
import { ControllerPicture } from './ControllerPicture';
import { NothingFound } from './NothingFound';
import { UnfinishedSetups } from './UnfinishedSetups';

const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;

interface FindStepProps {
  onSelect: (address: string) => void;
  onOpen: (setupId: number) => void;
  onCancel: () => void;
}

/** Searches for controllers by itself; one that is not listed can be entered by its address. */
export function FindStep({ onSelect, onOpen, onCancel }: FindStepProps) {
  const { t } = useWagoTranslations();
  const [range, setRange] = useState('');
  const [rangeInput, setRangeInput] = useState('');
  const [address, setAddress] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const discovery = useDiscoveryQuery(range);
  const found = discovery.data?.controllers ?? [];
  const searching = discovery.isFetching;
  const typed = address?.trim() ?? '';
  const target = address === null ? selected : IPV4.test(typed) ? typed : null;
  const searchAgain = () => void discovery.refetch();
  const nothing = !searching && discovery.data !== undefined && found.length === 0 && address === null;

  return (
    <div className="wg:flex wg:flex-col wg:gap-4">
      <UnfinishedSetups onOpen={onOpen} />
      {nothing ? (
        <NothingFound onEnterAddress={() => setAddress('')} onSearchAgain={searchAgain} />
      ) : (
        <>
          <div>
            <h2 className="wg:text-lg wg:font-semibold">{t('setup.find.title')}</h2>
            <p className="wg:text-muted">{t('setup.find.intro')}</p>
          </div>
          {searching && (
            <div role="status" className="wg:flex wg:items-center wg:gap-3">
              <Spinner size="sm" />
              {t('setup.find.searching')}
            </div>
          )}
          {discovery.isError && <StatusAlert status="danger" title={t('setup.find.failed')} />}
          {found.length > 0 && (
            <SelectableCardList
              aria-label={t('setup.find.cards')}
              selectionMode="single"
              selectedId={address === null ? selected : null}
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
                  <span className="wg:font-semibold">
                    {t(item.model ? 'setup.find.model' : 'setup.find.unknownModel')}
                  </span>
                  <span className="wg:text-sm wg:break-all wg:text-muted">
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
      {discovery.data?.rangeUnknown && (
        <Form
          className="wg:flex wg:flex-col wg:items-start wg:gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (rangeInput.trim() === range) searchAgain();
            else setRange(rangeInput.trim());
          }}
        >
          <TextField value={rangeInput} onChange={setRangeInput}>
            <Label>{t('setup.find.range')}</Label>
            <Input />
            <Description>{t('setup.find.rangeHint')}</Description>
          </TextField>
          <Button type="submit" variant="secondary" isDisabled={!rangeInput.trim()}>
            {t('setup.find.search')}
          </Button>
        </Form>
      )}
      <Form
        className="wg:flex wg:flex-col wg:gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (target) onSelect(target);
        }}
      >
        {address === null ? (
          !nothing && (
            <Button variant="ghost" className="wg:self-start" onPress={() => setAddress('')}>
              {t('setup.find.notListed')}
            </Button>
          )
        ) : (
          <TextField
            autoFocus
            className="wg:max-w-sm"
            value={address}
            onChange={setAddress}
            isInvalid={typed.length > 6 && !IPV4.test(typed)}
          >
            <Label>{t('setup.find.address')}</Label>
            <Input inputMode="decimal" />
            <Description>{t('setup.find.addressHint')}</Description>
            <FieldError>{t('setup.find.addressError')}</FieldError>
          </TextField>
        )}
        <div className="wg:flex wg:justify-end wg:gap-2">
          <Button variant="secondary" onPress={onCancel}>
            {t('setup.find.cancel')}
          </Button>
          <Button type="submit" isDisabled={!target}>
            {t('setup.find.continue')}
          </Button>
        </div>
      </Form>
    </div>
  );
}
