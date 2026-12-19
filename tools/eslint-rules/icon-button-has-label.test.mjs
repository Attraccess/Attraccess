import { createRequire } from 'node:module';
import { describe, it } from 'node:test';
import { RuleTester } from 'eslint';

const require = createRequire(import.meta.url);
const rule = require('./icon-button-has-label.cjs');

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({
  languageOptions: {
    parser: require('@typescript-eslint/parser'),
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
});

const missingName = [{ messageId: 'missingName' }];
const missingDefaultName = [{ messageId: 'missingDefaultName' }];

tester.run('icon-button-has-label', rule, {
  valid: [
    // DashboardPinToggle
    `import { StarIcon } from 'lucide-react';
     <ToggleButton isIconOnly size="sm" variant="ghost" isSelected={isPinned}
       aria-label={isPinned ? t('pin.remove') : t('pin.add')} data-cy="dashboard-pin-toggle">
       <StarIcon className="w-4 h-4" fill={isPinned ? 'currentColor' : 'none'} />
     </ToggleButton>;`,
    // TableRowActions trigger
    `import { MoreVerticalIcon } from 'lucide-react';
     <DropdownTrigger
       className={cn(buttonVariants({ variant: 'ghost', size: 'sm', isIconOnly: true }), 'inline-flex')}
       aria-label={label} isDisabled={isPending}>
       {isPending ? <Spinner size="sm" color="current" /> : <MoreVerticalIcon className="size-4" />}
     </DropdownTrigger>;`,
    // RemoveItem: aria-label, and a ConfirmableButton label that is an sr-only span
    `import { Trash2Icon } from 'lucide-react';
     <Button isIconOnly size="sm" variant="ghost" aria-label={label} onPress={onRemove}>
       <Trash2Icon className="size-4" />
     </Button>;`,
    '<Button isIconOnly variant="ghost"><span className="sr-only">{label}</span><TrashIcon /></Button>;',
    '<Button {...triggerProps} />;',
    '<button type="submit" hidden />;',
    '<Button aria-hidden="true"><XIcon /></Button>;',
    '<Button variant="primary">Save</Button>;',
    "<Button isIconOnly={false}>{t('save')}</Button>;",
    "<Button><PlusIcon /> {t('add')}</Button>;",
    '<Button aria-labelledby="heading-id"><XIcon /></Button>;',
    "<Drawer.CloseTrigger aria-label={t('close')} />;",
    "<Tag.RemoveButton aria-label={t('removeTag', { name })} />;",
    "<CloseButton aria-label={t('close')} />;",
    // Not a checked element
    '<IconButtonWrapper><XIcon /></IconButtonWrapper>;',
    '<Tooltip><Tooltip.Trigger><span><XIcon /></span></Tooltip.Trigger></Tooltip>;',
    '<Button hidden={true}><XIcon /></Button>;',
    "<Button isIconOnly aria-label={t('remove')} {...props}><XIcon /></Button>;",
    "<Button isIconOnly><><XIcon /> {t('remove')}</></Button>;",
    // Documented limit: any non-icon element counts as a name
    '<Button isIconOnly><Spinner /></Button>;',
  ],
  invalid: [
    // FieldOptionsEditor: isIconOnly with an icon
    {
      code: `import { X } from 'lucide-react';
             <Button variant="danger-soft" isIconOnly onPress={() => remove(index)}><X /></Button>;`,
      errors: missingName,
    },
    // edgeWithDeleteButton: implicit icon-only Button whose only child is a lucide icon
    {
      code: `import { Trash2Icon as Trash } from 'lucide-react';
             <Button size="sm" variant="danger" onPress={onDelete}><Trash /></Button>;`,
      errors: missingName,
    },
    // SSO eye toggle: a ternary of icons inside a Tooltip
    {
      code: `import { Eye, EyeOff } from 'lucide-react';
             <Tooltip><Button isIconOnly variant="ghost" onPress={toggle}>{shown ? <EyeOff /> : <Eye />}</Button>
             <Tooltip.Content>{t('show')}</Tooltip.Content></Tooltip>;`,
      errors: missingName,
    },
    // Terminal: childless isIconOnly Button
    { code: '<Button isIconOnly size="sm" onPress={toggle} />;', errors: missingName },
    // imageUpload: raw <button> with <X/>
    {
      code: `import { X } from 'lucide-react';
             <button className="absolute top-2 right-2" onClick={remove}><X size={16} /></button>;`,
      errors: missingName,
    },
    // Session menus: DropdownTrigger styled as an icon button (the icon-only child decides, not the class)
    {
      code: `import { ChevronDownIcon } from 'lucide-react';
             <DropdownTrigger className={\`\${buttonVariants({ isIconOnly: true, variant: 'secondary' })} rounded-l-none\`}>
               <ChevronDownIcon />
             </DropdownTrigger>;`,
      errors: missingName,
    },
    // Conditional icon via &&
    { code: '<Button isIconOnly>{isLoading && <SpinnerIcon />}</Button>;', errors: missingName },
    // HeroUI defaults with an English-only name
    { code: '<Drawer.CloseTrigger />;', errors: missingDefaultName },
    { code: '<ModalCloseTrigger />;', errors: missingDefaultName },
    { code: '<DrawerCloseTrigger className="x" />;', errors: missingDefaultName },
    { code: '<Tag.RemoveButton />;', errors: missingDefaultName },
    { code: '<CloseButton onPress={close} />;', errors: missingDefaultName },
    { code: "<CloseButton>{t('close')}</CloseButton>;", errors: missingDefaultName },
    // An empty name is no name
    { code: '<Button isIconOnly aria-label=""><XIcon /></Button>;', errors: missingName },
    { code: '<Button isIconOnly aria-label={``}><XIcon /></Button>;', errors: missingName },
    { code: '<Button isIconOnly aria-label={undefined}><XIcon /></Button>;', errors: missingName },
    { code: '<Button isIconOnly aria-label={null}><XIcon /></Button>;', errors: missingName },
    { code: '<Button isIconOnly aria-label=" "><XIcon /></Button>;', errors: missingName },
    // Blank children, fragments and spacers give no name
    { code: '<Button isIconOnly> </Button>;', errors: missingName },
    { code: "<Button isIconOnly><XIcon />{' '}</Button>;", errors: missingName },
    { code: '<Button isIconOnly><XIcon />{``}</Button>;', errors: missingName },
    { code: '<Button isIconOnly><><XIcon /></></Button>;', errors: missingName },
    { code: '<Button isIconOnly={false} />;', errors: missingName },
    { code: '<ToggleButton isSelected={on}><StarIcon /></ToggleButton>;', errors: missingName },
    // A namespace lucide import is an icon too
    {
      code: `import * as Lucide from 'lucide-react';
             <Button isIconOnly><Lucide.X /></Button>;`,
      errors: missingName,
    },
    // hidden / aria-hidden set to false do not hide the element
    { code: '<Button hidden={false}><XIcon /></Button>;', errors: missingName },
    { code: '<Button aria-hidden="false"><XIcon /></Button>;', errors: missingName },
    { code: '<Button aria-hidden={false}><XIcon /></Button>;', errors: missingName },
    // Close triggers need a name even with children
    { code: '<Drawer.CloseTrigger><XIcon /></Drawer.CloseTrigger>;', errors: missingDefaultName },
    // A spread does not count when allowSpread is false
    {
      code: '<Button isIconOnly {...props}><XIcon /></Button>;',
      options: [{ allowSpread: false }],
      errors: missingName,
    },
  ],
});
