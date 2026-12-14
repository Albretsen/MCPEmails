import Air from '../air';
import { copy, examples } from './copy';
import Launch from './Launch';

// No lab controls, query overrides, staging metadata or second schema graph.
export default function AirHome() {
  return (
    <>
      <Air copy={copy} examples={examples} demo="sales" motion="breeze" launch />
      <Launch />
    </>
  );
}
