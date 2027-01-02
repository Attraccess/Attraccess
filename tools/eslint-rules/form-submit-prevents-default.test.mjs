import { createRequire } from 'node:module';
import { describe, it } from 'node:test';
import { RuleTester } from 'eslint';

const require = createRequire(import.meta.url);
const rule = require('./form-submit-prevents-default.cjs');

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({
  languageOptions: {
    parser: require('@typescript-eslint/parser'),
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
});

const hero = "import { Form } from '@heroui/react';\n";
const missingOnSubmit = [{ messageId: 'missingOnSubmit' }];
const missingPreventDefault = [{ messageId: 'missingPreventDefault' }];
const unresolvedHandler = [{ messageId: 'unresolvedHandler' }];

tester.run('form-submit-prevents-default', rule, {
  valid: [
    `${hero}<Form onSubmit={(event) => { event.preventDefault(); void save(); }} />;`,
    '<form onSubmit={(event) => event.preventDefault()} />;',
    '<form onSubmit={(event) => { event?.preventDefault(); }} />;',
    // Statements that neither leave nor wait may come first
    '<form onSubmit={(event) => { const form = event.currentTarget; event.preventDefault(); if (!form) return; }} />;',
    // Handlers defined in the file
    'const submit = async (e: FormEvent) => { e.preventDefault(); await save(); }; <form onSubmit={submit} />;',
    'function submit(e) { e.preventDefault(); } <form onSubmit={submit} />;',
    'const submit = useCallback((e) => { e.preventDefault(); }, []); <form onSubmit={submit} />;',
    'const submit = React.useCallback((e) => { e.preventDefault(); }, []); <form onSubmit={submit} />;',
    // The event is handed on to a function that does it
    'const submit = async (x, e) => { e.preventDefault(); }; <form onSubmit={(e) => void submit(1, e)} />;',
    // NewDeviceFlow: a component of the file that is only called Form
    'const Form = provider.component; <Form onDone={close} />;',
    "import { Form } from './Form'; <Form />;",
    `${hero}<Input />;`,
  ],
  invalid: [
    // The billing editor and the two Shelly forms before ATT-1902: useCallback without the event
    {
      code: `${hero}const onSubmit = useCallback(async () => { if (!configuration) { return; } await save(); }, []);
             <Form onSubmit={onSubmit} className="flex" />;`,
      errors: missingPreventDefault,
    },
    // Pairing a SumUp reader before ATT-1902
    {
      code: `${hero}const onSubmit = useCallback(() => { if (!formRef.current?.checkValidity()) return; pair(); }, []);
             <Form onSubmit={onSubmit} ref={formRef} />;`,
      errors: missingPreventDefault,
    },
    { code: '<form><input /></form>;', errors: missingOnSubmit },
    { code: `${hero}<Form {...props} />;`, errors: missingOnSubmit },
    { code: '<form onSubmit />;', errors: missingOnSubmit },
    { code: "import { Form as F } from '@heroui/react'; <F />;", errors: missingOnSubmit },
    { code: "import * as Hero from '@heroui/react'; <Hero.Form />;", errors: missingOnSubmit },
    // Too late or not in every case
    {
      code: '<form onSubmit={(e) => { if (busy) return; e.preventDefault(); }} />;',
      errors: missingPreventDefault,
    },
    { code: '<form onSubmit={async (e) => { await save(); e.preventDefault(); }} />;', errors: missingPreventDefault },
    { code: '<form onSubmit={(e) => { if (ready) e.preventDefault(); }} />;', errors: missingPreventDefault },
    { code: '<form onSubmit={(e) => { later(() => e.preventDefault()); }} />;', errors: missingPreventDefault },
    { code: '<form onSubmit={(e) => { other.preventDefault(); }} />;', errors: missingPreventDefault },
    { code: 'const submit = (e) => save(e); <form onSubmit={submit} />;', errors: missingPreventDefault },
    // Not defined in this file
    { code: '<form onSubmit={props.onSubmit} />;', errors: unresolvedHandler },
    { code: "import { submit } from './submit'; <form onSubmit={submit} />;", errors: unresolvedHandler },
    { code: 'const { submit } = useThing(); <form onSubmit={submit} />;', errors: unresolvedHandler },
    { code: 'const { handleSubmit } = useForm(); <form onSubmit={handleSubmit(save)} />;', errors: unresolvedHandler },
  ],
});
