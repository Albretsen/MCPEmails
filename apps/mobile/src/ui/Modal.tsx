import { Modal as NativeModal, type ModalProps } from 'react-native';

const orientations: ModalProps['supportedOrientations'] = ['portrait', 'landscape-left', 'landscape-right'];

/** The system's modal. Unless told otherwise iOS turns the whole app upright while one is open. */
export function Modal(props: ModalProps) {
  return <NativeModal supportedOrientations={orientations} {...props} />;
}
